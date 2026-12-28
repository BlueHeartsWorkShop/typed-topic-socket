import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { createElement, StrictMode, useEffect, useLayoutEffect } from 'react'
import { createApp, createSSRApp, defineComponent, effectScope, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createTopicSocket, defaultJsonProtocolAdapter } from '../src'
import type { ProtocolAdapter, SocketStatus, TopicFrame, TopicSocket, TopicSocketOptions } from '../src'
import { useTopic as useReactTopic, useTopicSocket as useReactTopicSocket } from '../src/react'
import { createTopicStore } from '../src/svelte'
import { useSocketStatus, useTopicSocket as useVueTopicSocket } from '../src/vue'
import { createMockFactory, MockWebSocket } from './mock-websocket'

type Incoming = { price: { value: number } }
type Outgoing = { snapshot: { depth: number } }

const sockets: { disconnect(): void }[] = []

function setup(options: Partial<TopicSocketOptions> = {}) {
  const factory = createMockFactory()
  const socket = createTopicSocket<Incoming, Outgoing>({
    url: 'ws://test.invalid',
    createWebSocket: factory.createWebSocket,
    heartbeat: false,
    ...options,
  })
  sockets.push(socket)
  return { socket, factory }
}

function connected(options: Partial<TopicSocketOptions> = {}) {
  const context = setup(options)
  context.socket.connect()
  context.factory.last.open()
  return context
}

const join = (topic: string): TopicFrame => ({ type: 'join', topic })
const price = (value: number): TopicFrame => ({ type: 'event', topic: 'doc:1', event: 'price', payload: { value } })

function captureMicrotasks(): (() => void)[] {
  const tasks: (() => void)[] = []
  vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((task) => { tasks.push(task) })
  return tasks
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
})

afterEach(() => {
  cleanup()
  for (const socket of sockets.splice(0)) socket.disconnect()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('H1/M3: transport errors', () => {
  it('forwards errors of the current transport and keeps listening after disconnect', () => {
    const onError = vi.fn()
    const { socket, factory } = connected({ onError })
    const transport = factory.last
    transport.error()
    expect(onError).toHaveBeenCalledOnce()
    expect(socket.getStatus()).toBe('open')

    socket.disconnect()
    expect(transport.listenerCount('error')).toBe(1)
    transport.error()
    expect(onError).toHaveBeenCalledOnce()
  })

  it('listens on a transport that is closed before being adopted', () => {
    const factory = createMockFactory()
    const socket: TopicSocket = createTopicSocket({
      url: 'ws://test.invalid',
      createWebSocket: (url) => {
        const transport = factory.createWebSocket(url)
        socket.disconnect()
        return transport
      },
    })
    socket.connect()
    expect(factory.last.readyState).toBe(3)
    expect(factory.last.listenerCount('error')).toBe(1)
  })

  it('reports factory failures and survives a throwing onError', () => {
    const failure = new Error('refused')
    const onError = vi.fn(() => { throw new Error('reporter failed') })
    const { socket } = setup({ onError, createWebSocket: () => { throw failure } })
    expect(() => socket.connect()).not.toThrow()
    expect(onError).toHaveBeenCalledWith(failure)
    expect(socket.getStatus()).toBe('reconnecting')
  })

  it('reports send failures and still throws to the caller', () => {
    const onError = vi.fn()
    const { socket, factory } = connected({ onError })
    factory.last.send = () => { throw new Error('buffer full') }
    expect(() => socket.send('doc:1', 'snapshot', { depth: 1 })).toThrow('could not send')
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'DISCONNECTED' }))
  })
})

describe('H3: half-open heartbeat', () => {
  it('reconnects even if the closing handshake never completes', () => {
    const transports: MockWebSocket[] = []
    const { socket } = connectedStalled(transports)
    vi.advanceTimersByTime(1200)
    expect(transports[0]?.closeCode).toBe(4000)
    expect(socket.getStatus()).toBe('reconnecting')
    vi.advanceTimersByTime(250)
    expect(transports).toHaveLength(2)
  })

  function connectedStalled(transports: MockWebSocket[]) {
    const context = setup({
      heartbeat: { intervalMs: 1000, timeoutMs: 200 },
      createWebSocket: (url) => {
        const transport = new MockWebSocket(url)
        transport.close = (code) => {
          transport.readyState = 2
          transport.closeCode = code
        }
        transports.push(transport)
        return transport
      },
    })
    context.socket.connect()
    transports[0]?.open()
    return context
  }
})

describe('M1/M2: timer bounds', () => {
  const tooLong = 2_147_483_648

  it.each<Partial<TopicSocketOptions>>([
    { requestTimeoutMs: tooLong },
    { reconnect: { initialDelayMs: 0 } },
    { reconnect: { initialDelayMs: tooLong } },
    { reconnect: { maxDelayMs: 0 } },
    { reconnect: { maxDelayMs: tooLong } },
    { heartbeat: { intervalMs: 0 } },
    { heartbeat: { timeoutMs: 0 } },
    { heartbeat: { intervalMs: tooLong } },
    { heartbeat: { timeoutMs: tooLong } },
  ])('rejects %o', (options) => {
    expect(() => setup(options)).toThrow(RangeError)
  })

  it('rejects an overflowing per-request timeout', async () => {
    const { socket } = connected()
    await expect(socket.request('doc:1', 'snapshot', { depth: 1 }, { timeoutMs: tooLong })).rejects.toThrow(RangeError)
  })
})

describe('M4: open-then-close storm', () => {
  it('keeps backing off while connections are unstable', () => {
    const { factory } = connected({ reconnect: { initialDelayMs: 100 } })
    factory.last.close(1006)
    vi.advanceTimersByTime(50)
    factory.last.open()
    factory.last.close(1006)
    vi.advanceTimersByTime(99)
    expect(factory.sockets).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(factory.sockets).toHaveLength(3)
  })

  it('counts unstable opens towards maxAttempts', () => {
    const { socket, factory } = connected({ reconnect: { initialDelayMs: 100, maxAttempts: 2 } })
    factory.last.close(1006)
    vi.advanceTimersByTime(50)
    factory.last.open()
    factory.last.close(1006)
    vi.advanceTimersByTime(100)
    factory.last.open()
    factory.last.close(1006)
    expect(socket.getStatus()).toBe('closed')
  })

  it('resets the backoff on a pong', () => {
    const { factory } = connected({
      reconnect: { initialDelayMs: 1000 },
      heartbeat: { intervalMs: 10, timeoutMs: 100 },
    })
    factory.last.close(1006)
    vi.advanceTimersByTime(500)
    factory.last.open()
    vi.advanceTimersByTime(10)
    factory.last.receive({ type: 'pong' })
    factory.last.close(1006)
    vi.advanceTimersByTime(500)
    expect(factory.sockets).toHaveLength(3)
  })

  it('stops when shouldReconnect returns false', async () => {
    const shouldReconnect = vi.fn((event: { code: number }) => event.code !== 1008)
    const { socket, factory } = connected({ reconnect: { shouldReconnect } })
    const result = socket.request('doc:1', 'snapshot', { depth: 1 })
    factory.last.close(1008, 'denied')
    await expect(result).rejects.toMatchObject({ code: 'DISCONNECTED' })
    expect(shouldReconnect.mock.calls[0]?.[0].code).toBe(1008)
    expect(socket.getStatus()).toBe('closed')
    vi.advanceTimersByTime(60_000)
    expect(factory.sockets).toHaveLength(1)
  })

  it('reconnects when shouldReconnect throws', () => {
    const { socket, factory } = connected({
      reconnect: { shouldReconnect: () => { throw new Error('bad predicate') } },
    })
    factory.last.close(1006)
    expect(socket.getStatus()).toBe('reconnecting')
  })
})

describe('M5/M6: outbound queue', () => {
  it('fails unserializable payloads at enqueue time', async () => {
    const { socket } = setup()
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(() => socket.send('doc:1', 'snapshot', { depth: 1n as unknown as number })).toThrow('encode')
    await expect(socket.request('doc:1', 'snapshot', circular as unknown as Outgoing['snapshot']))
      .rejects.toMatchObject({ code: 'PROTOCOL_ERROR' })
    expect(socket.getQueueSize()).toBe(0)
  })

  it('is not affected by payload mutation after enqueue', () => {
    const { socket, factory } = setup()
    const payload = { depth: 1 }
    socket.send('doc:1', 'snapshot', payload)
    payload.depth = 2
    socket.connect()
    factory.last.open()
    expect(factory.last.frames).toEqual([{ type: 'event', topic: 'doc:1', event: 'snapshot', payload: { depth: 1 } }])
  })

  it('requeues unsent frames in order when the flush fails', async () => {
    const { socket, factory } = setup()
    const result = socket.request('doc:1', 'snapshot', { depth: 1 })
    socket.send('doc:1', 'snapshot', { depth: 2 })
    socket.connect()
    const first = factory.last
    first.send = () => { throw new Error('flush failed') }
    first.open()

    expect(first.readyState).toBe(3)
    expect(socket.getStatus()).toBe('reconnecting')
    expect(socket.getQueueSize()).toBe(2)

    vi.advanceTimersByTime(250)
    factory.last.open()
    const [requestFrame, eventFrame] = factory.last.frames
    expect(eventFrame).toMatchObject({ payload: { depth: 2 } })
    if (requestFrame?.type !== 'event' || requestFrame.ref === undefined) throw new Error('No request was sent')
    factory.last.receive({ type: 'reply', ref: requestFrame.ref, ok: true, payload: 'done' })
    await expect(result).resolves.toBe('done')
  })
})

describe('L3-L7, L9: protocol and lifecycle edges', () => {
  it('keeps joins and leaves made during the flush', () => {
    const { socket, factory } = setup()
    const stopEarly = socket.subscribe('early', {})
    socket.send('doc:1', 'snapshot', { depth: 1 })
    socket.connect()
    const transport = factory.last
    const send = transport.send
    transport.send = (data) => {
      send(data)
      if ((JSON.parse(data as string) as TopicFrame).type !== 'event') return
      socket.subscribe('late', {})
      stopEarly()
    }
    transport.open()
    expect(transport.frames.map((frame) => ('topic' in frame ? `${frame.type}:${frame.topic}` : frame.type)))
      .toEqual(['join:early', 'event:doc:1', 'join:late', 'leave:early'])
  })

  it('recovers when a join cannot be sent on open', () => {
    const { socket, factory } = setup()
    socket.subscribe('doc:1', {})
    socket.connect()
    const first = factory.last
    first.send = () => { throw new Error('join failed') }
    first.open()
    expect(first.readyState).toBe(3)
    expect(socket.getStatus()).toBe('reconnecting')

    vi.advanceTimersByTime(250)
    factory.last.open()
    expect(factory.last.frames).toEqual([join('doc:1')])
  })

  it('stops dispatching once a handler disconnects', () => {
    const { socket, factory } = connected()
    const later = vi.fn()
    socket.subscribe('doc:1', { price: () => socket.disconnect() })
    socket.subscribe('doc:1', { price: later })
    factory.last.receive(price(1))
    expect(later).not.toHaveBeenCalled()
  })

  it('drops a superseded status notification even if the status returns', () => {
    const { socket, factory } = setup()
    let restarted = false
    const seen: SocketStatus[] = []
    socket.onStatusChange((status) => {
      if (status !== 'connecting' || restarted) return
      restarted = true
      socket.disconnect()
      socket.connect()
    })
    socket.onStatusChange((status) => seen.push(status))
    socket.connect()
    expect(seen).toEqual(['closed', 'connecting'])
    expect(factory.sockets).toHaveLength(1)
  })

  it.each([null, 'text', 7])('reports a decoded %o as a protocol error', (decoded) => {
    const onProtocolError = vi.fn()
    const protocol: ProtocolAdapter = {
      encode: (frame) => JSON.stringify(frame),
      decode: () => decoded as unknown as TopicFrame,
    }
    const { factory } = connected({ protocol, onProtocolError })
    expect(() => factory.last.receive('x')).not.toThrow()
    expect(onProtocolError).toHaveBeenCalledWith(expect.objectContaining({ code: 'PROTOCOL_ERROR' }))
  })

  it('handles a transport that is already closed', () => {
    const { socket } = setup({
      createWebSocket: (url) => {
        const transport = new MockWebSocket(url)
        transport.readyState = 3
        return transport
      },
    })
    socket.connect()
    expect(socket.getStatus()).toBe('reconnecting')
  })

  it('abandons immediately when heartbeat ping send fails', () => {
    const onError = vi.fn()
    const { socket, factory } = connected({
      onError,
      heartbeat: { intervalMs: 1000, timeoutMs: 5000 },
    })
    const first = factory.last
    first.send = () => { throw new Error('ping write failed') }
    vi.advanceTimersByTime(1000)
    expect(first.readyState).toBe(3)
    expect(socket.getStatus()).toBe('reconnecting')
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'DISCONNECTED' }))
  })

  it('keeps the connection open when heartbeat ping encode is skipped', () => {
    const onProtocolError = vi.fn()
    const protocol: ProtocolAdapter = {
      encode(frame) {
        if (frame.type === 'ping') throw new Error('cannot encode ping')
        return JSON.stringify(frame)
      },
      decode: (data) => defaultJsonProtocolAdapter.decode(data),
    }
    const { socket, factory } = connected({
      protocol,
      onProtocolError,
      heartbeat: { intervalMs: 1000, timeoutMs: 200 },
    })
    vi.advanceTimersByTime(1250)
    expect(onProtocolError).toHaveBeenCalledWith(expect.objectContaining({ code: 'PROTOCOL_ERROR' }))
    expect(factory.last.readyState).toBe(1)
    expect(socket.getStatus()).toBe('open')
  })

  it('isolates transport.close() errors in startConnection and disconnect', () => {
    const closeError = new Error('close boom')
    const onError = vi.fn()
    const factory = createMockFactory()
    const socket: TopicSocket = createTopicSocket({
      url: 'ws://test.invalid',
      onError,
      heartbeat: false,
      createWebSocket: (url) => {
        const transport = factory.createWebSocket(url)
        transport.close = () => { throw closeError }
        socket.disconnect()
        return transport
      },
    })
    expect(() => socket.connect()).not.toThrow()
    expect(onError).toHaveBeenCalledWith(closeError)

    const disconnectError = new Error('disconnect close boom')
    const onDisconnectError = vi.fn()
    const ctx = connected({ onError: onDisconnectError })
    ctx.factory.last.close = () => { throw disconnectError }
    expect(() => ctx.socket.disconnect()).not.toThrow()
    expect(ctx.socket.getStatus()).toBe('closed')
    expect(onDisconnectError).toHaveBeenCalledWith(disconnectError)
  })

  it('abandons the connection when unsubscribe leave fails to send', () => {
    const onError = vi.fn()
    const { socket, factory } = connected({ onError })
    const unsubscribe = socket.subscribe('doc:1', {})
    const first = factory.last
    first.send = () => { throw new Error('leave failed') }
    unsubscribe()
    expect(first.readyState).toBe(3)
    expect(socket.getStatus()).toBe('reconnecting')
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'DISCONNECTED' }))
  })

  it('keeps queue size within maxQueueSize when onError re-entrantly enqueues during flush rollback', async () => {
    const factory = createMockFactory()
    let reentered = false
    let reentrantRequest: Promise<unknown> | undefined
    const socket = createTopicSocket<Incoming, Outgoing>({
      url: 'ws://test.invalid',
      createWebSocket: factory.createWebSocket,
      heartbeat: false,
      maxQueueSize: 1,
      onError() {
        if (reentered) return
        reentered = true
        reentrantRequest = socket.request('doc:1', 'snapshot', { depth: 99 })
      },
    })
    sockets.push(socket)
    socket.send('doc:1', 'snapshot', { depth: 1 })
    socket.connect()
    const first = factory.last
    first.send = () => { throw new Error('flush failed') }
    first.open()
    expect(socket.getQueueSize()).toBe(1)
    expect(socket.getStatus()).toBe('reconnecting')
    await expect(reentrantRequest).rejects.toMatchObject({ code: 'DISCONNECTED', message: 'The outbound queue is full' })
  })

  it('ignores non-function handler properties without throwing', () => {
    const { socket, factory } = connected()
    socket.subscribe('doc:1', { price: 'not-a-function' as unknown as Incoming['price'] & (() => void) })
    expect(() => factory.last.receive(price(1))).not.toThrow()
  })

  it.each(['__proto__', 'constructor', 'toString'])('does not invoke prototype methods for event %s', (event) => {
    const { socket, factory } = connected()
    const inheritedSpy = vi.fn()
    const proto = { constructor: inheritedSpy, toString: inheritedSpy }
    const handlers = Object.create(proto) as Record<string, unknown>
    socket.subscribe('doc:1', handlers)
    expect(() => factory.last.receive(JSON.stringify({
      type: 'event',
      topic: 'doc:1',
      event,
      payload: {},
    }))).not.toThrow()
    expect(inheritedSpy).not.toHaveBeenCalled()
  })

  it.each<unknown>([
    123,
    null,
    undefined,
    '{broken',
    'null',
    '[]',
    '"str"',
    '42',
    '{}',
    '{"type":"unknown"}',
    '{"type":"join"}',
    '{"type":"leave","topic":123}',
    '{"type":"event","topic":"a"}',
    '{"type":"event","topic":"a","event":"b","ref":123}',
    '{"type":"reply","ref":1,"ok":true}',
    '{"type":"reply","ref":"1","ok":"yes"}',
  ])('rejects malformed JSON frame %j', (raw) => {
    expect(() => defaultJsonProtocolAdapter.decode(raw)).toThrow(expect.objectContaining({ code: 'PROTOCOL_ERROR' }))
  })

  it.each<Partial<TopicSocketOptions>>([
    { maxQueueSize: -1 },
    { maxQueueSize: 1.5 },
    { maxQueueSize: Number.NaN },
    { maxQueueSize: Number.POSITIVE_INFINITY },
    { requestTimeoutMs: Number.NaN },
    { requestTimeoutMs: Number.NEGATIVE_INFINITY },
    { reconnect: { initialDelayMs: -5 } },
    { reconnect: { initialDelayMs: 1.2 } },
    { reconnect: { maxDelayMs: Number.NaN } },
    { reconnect: { maxAttempts: -1 } },
    { reconnect: { maxAttempts: 0.5 } },
    { reconnect: { maxAttempts: Number.POSITIVE_INFINITY } },
    { heartbeat: { intervalMs: Number.NaN } },
    { heartbeat: { timeoutMs: -1 } },
  ])('rejects invalid numeric option %o', (options) => {
    expect(() => setup(options)).toThrow(RangeError)
  })
})

describe('M7: svelte subscriber isolation', () => {
  it('delivers to later subscribers and rethrows asynchronously', () => {
    const { socket, factory } = connected()
    const store = createTopicStore(socket, 'doc:1', 'price', { value: 0 })
    const later = vi.fn()
    store.subscribe(({ value }) => {
      if (value > 0) throw new Error('boom')
    })
    store.subscribe(later)
    const tasks = captureMicrotasks()
    factory.last.receive(price(1))
    expect(later).toHaveBeenLastCalledWith({ value: 1 })
    expect(tasks).toHaveLength(1)
    expect(tasks[0]).toThrow('boom')
  })
})

describe('H2/M8: react', () => {
  it('lets child effects send under StrictMode', async () => {
    const factory = createMockFactory()
    let socket: TopicSocket | undefined

    function Child({ client }: { client: TopicSocket }) {
      useEffect(() => client.send('doc:1', 'hello', {}), [client])
      return null
    }
    function Parent() {
      socket = useReactTopicSocket({
        url: 'ws://test.invalid',
        createWebSocket: factory.createWebSocket,
        heartbeat: false,
      })
      return createElement(Child, { client: socket })
    }

    const view = render(createElement(StrictMode, null, createElement(Parent)))
    await Promise.resolve()
    expect(socket?.getStatus()).toBe('connecting')
    expect(factory.sockets).toHaveLength(1)
    act(() => factory.last.open())
    expect(factory.last.frames).toHaveLength(2)

    view.unmount()
    await Promise.resolve()
    expect(socket?.getStatus()).toBe('closed')
  })

  it('replaces the socket only when the URL changes', async () => {
    const factory = createMockFactory()
    const view = renderHook(
      ({ url }) => useReactTopicSocket({ url: new URL(url), createWebSocket: factory.createWebSocket, heartbeat: false }),
      { initialProps: { url: 'ws://test.invalid/?user=1' } },
    )
    const first = view.result.current
    view.rerender({ url: 'ws://test.invalid/?user=1' })
    expect(view.result.current).toBe(first)

    view.rerender({ url: 'ws://test.invalid/?user=2' })
    await Promise.resolve()
    expect(view.result.current).not.toBe(first)
    expect(first.getStatus()).toBe('closed')
    expect(factory.sockets).toHaveLength(2)
    expect(String(factory.last.url)).toContain('user=2')
    view.unmount()
    await Promise.resolve()
    expect(factory.last.readyState).toBe(3)
  })

  it('drops events delivered between useLayoutEffect and useEffect cleanup when enabled turns false', () => {
    const { socket, factory } = connected()
    const handler = vi.fn()

    function Subscriber({ enabled }: { enabled: boolean }) {
      useReactTopic(socket, 'doc:1', { price: handler }, { enabled })
      useLayoutEffect(() => {
        if (!enabled) factory.last.receive(price(42))
      }, [enabled])
      return null
    }

    const view = render(createElement(Subscriber, { enabled: true }))
    view.rerender(createElement(Subscriber, { enabled: false }))
    expect(handler).not.toHaveBeenCalled()
  })
})

describe('H4/M9: vue', () => {
  function component(factory: ReturnType<typeof createMockFactory>) {
    return defineComponent(() => {
      const socket = useVueTopicSocket({
        url: 'ws://test.invalid',
        createWebSocket: factory.createWebSocket,
        heartbeat: false,
      })
      const status = useSocketStatus(socket)
      return () => h('p', status.value)
    })
  }

  it('connects on mount and disconnects on unmount', () => {
    const factory = createMockFactory()
    const app = createApp(component(factory))
    app.mount(document.createElement('div'))
    expect(factory.sockets).toHaveLength(1)
    app.unmount()
    expect(factory.last.readyState).toBe(3)
  })

  it('opens no socket during server rendering', async () => {
    const factory = createMockFactory()
    await expect(renderToString(createSSRApp(component(factory)))).resolves.toBe('<p>idle</p>')
    expect(factory.sockets).toHaveLength(0)
  })

  it('registers no status listener without a window', () => {
    const { socket } = setup()
    const onStatusChange = vi.spyOn(socket, 'onStatusChange')
    vi.stubGlobal('window', undefined)
    const scope = effectScope()
    scope.run(() => useSocketStatus(socket))
    scope.stop()
    expect(onStatusChange).not.toHaveBeenCalled()
  })
})
