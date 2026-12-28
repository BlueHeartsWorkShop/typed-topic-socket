import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTopicSocket, TopicSocketError } from '../src'
import type { ProtocolAdapter, RequestOptions, SocketStatus,TopicFrame, TopicSocketOptions } from '../src'
import { createMockFactory } from './mock-websocket'

type Incoming = { price: { value: number }; alert: { text: string } }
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
const leave = (topic: string): TopicFrame => ({ type: 'leave', topic })
const snapshot = (depth: number) => ({ type: 'event', topic: 'ticker:btc', event: 'snapshot', payload: { depth } })

beforeEach(() => {
  vi.useFakeTimers()
  // Full jitter picks floor(random * ceiling).
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
})

afterEach(() => {
  for (const socket of sockets.splice(0)) socket.disconnect()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('status', () => {
  it('walks through the state machine and reconnects via connect() after closed', () => {
    const { socket, factory } = setup()
    const seen: SocketStatus[] = []
    socket.onStatusChange((status) => seen.push(status))
    expect(socket.getStatus()).toBe('idle')

    socket.connect()
    socket.connect()
    expect(factory.sockets).toHaveLength(1)
    factory.last.open()
    factory.last.close(1006)
    vi.advanceTimersByTime(250)
    factory.last.open()
    socket.disconnect()
    socket.connect()
    factory.last.open()

    expect(seen).toEqual(['connecting', 'open', 'reconnecting', 'open', 'closed', 'connecting', 'open'])
    expect(factory.sockets).toHaveLength(3)
  })

  it('stops notifying a removed listener', () => {
    const { socket } = setup()
    const listener = vi.fn()
    socket.onStatusChange(listener)()
    socket.connect()
    expect(listener).not.toHaveBeenCalled()
  })

  it('waits for close after an error event', () => {
    const { socket, factory } = connected()
    factory.last.error()
    expect(socket.getStatus()).toBe('open')
  })
})

describe('topic subscriptions', () => {
  it('ref-counts join and leave with idempotent unsubscribe', () => {
    const { socket, factory } = connected()
    const first = socket.subscribe('ticker:btc', {})
    const second = socket.subscribe('ticker:btc', {})
    expect(factory.last.frames).toEqual([join('ticker:btc')])
    expect(socket.getSubscriberCount('ticker:btc')).toBe(2)

    first()
    first()
    expect(factory.last.frames).toEqual([join('ticker:btc')])
    expect(socket.getSubscriberCount('ticker:btc')).toBe(1)

    second()
    second()
    expect(factory.last.frames).toEqual([join('ticker:btc'), leave('ticker:btc')])
    expect(socket.getActiveTopics()).toEqual([])
  })

  it('delivers events to subscribers of the matching topic only', () => {
    const { socket, factory } = connected()
    const price = vi.fn()
    const other = vi.fn()
    socket.subscribe('ticker:btc', { price })
    socket.subscribe('doc:1', { price: other })
    factory.last.receive({ type: 'event', topic: 'ticker:btc', event: 'price', payload: { value: 7 } })
    expect(price).toHaveBeenCalledExactlyOnceWith({ value: 7 })
    expect(other).not.toHaveBeenCalled()
  })

  it('ignores a pre-aborted signal', () => {
    const { socket, factory } = connected()
    const controller = new AbortController()
    controller.abort()
    socket.subscribe('notifications', {}, { signal: controller.signal })
    expect(factory.last.frames).toEqual([])
    expect(socket.getSubscriberCount('notifications')).toBe(0)
  })

  it('unsubscribes on abort and tolerates a later manual unsubscribe', () => {
    const { socket, factory } = connected()
    const controller = new AbortController()
    const unsubscribe = socket.subscribe('notifications', {}, { signal: controller.signal })
    controller.abort()
    unsubscribe()
    expect(factory.last.frames).toEqual([join('notifications'), leave('notifications')])
  })

  it('joins active topics on open and again after reconnect', () => {
    const { socket, factory } = setup()
    socket.subscribe('ticker:btc', {})
    socket.subscribe('ticker:btc', {})
    socket.subscribe('metrics:cpu', {})
    socket.subscribe('doc:1', {})()
    socket.connect()
    factory.last.open()
    const joins = [join('ticker:btc'), join('metrics:cpu')]
    expect(factory.last.frames).toEqual(joins)

    factory.last.close(1006)
    vi.advanceTimersByTime(250)
    factory.last.open()
    expect(factory.sockets).toHaveLength(2)
    expect(factory.last.frames).toEqual(joins)
  })
})

describe('reconnect', () => {
  it('backs off exponentially with full jitter up to maxDelayMs', () => {
    const { socket, factory } = connected({ reconnect: { initialDelayMs: 100, maxDelayMs: 300 } })
    factory.last.close(1006)
    // Ceilings 100, 200, 300, 300 with random = 0.5.
    for (const [index, delay] of [50, 100, 150, 150].entries()) {
      vi.advanceTimersByTime(delay - 1)
      expect(factory.sockets).toHaveLength(index + 1)
      vi.advanceTimersByTime(1)
      expect(factory.sockets).toHaveLength(index + 2)
      factory.last.close(1006)
    }
    expect(socket.getStatus()).toBe('reconnecting')
  })

  it('resets the backoff after a stable open', () => {
    const { factory } = connected({ reconnect: { initialDelayMs: 100 } })
    factory.last.close(1006)
    vi.advanceTimersByTime(50)
    factory.last.close(1006)
    vi.advanceTimersByTime(100)
    factory.last.open()
    vi.advanceTimersByTime(100)
    factory.last.close(1006)
    vi.advanceTimersByTime(50)
    expect(factory.sockets).toHaveLength(4)
  })

  it('reconnects immediately on the online event, only once', () => {
    const { socket, factory } = connected({ reconnect: { initialDelayMs: 10_000 } })
    factory.last.close(1006)
    globalThis.dispatchEvent(new Event('online'))
    expect(factory.sockets).toHaveLength(2)
    globalThis.dispatchEvent(new Event('online'))
    vi.advanceTimersByTime(10_000)
    expect(factory.sockets).toHaveLength(2)
    expect(socket.getStatus()).toBe('reconnecting')
  })

  it('closes after maxAttempts and can be restarted', async () => {
    const { socket, factory } = connected({ reconnect: { initialDelayMs: 10, maxAttempts: 2 } })
    socket.subscribe('doc:1', {})
    factory.last.close(1006)
    const result = expect(socket.request('doc:1', 'snapshot', { depth: 1 })).rejects.toMatchObject({
      code: 'DISCONNECTED',
    })
    vi.advanceTimersByTime(5)
    factory.last.close(1006)
    vi.advanceTimersByTime(10)
    factory.last.close(1006)

    expect(socket.getStatus()).toBe('closed')
    expect(socket.getQueueSize()).toBe(0)
    await result
    globalThis.dispatchEvent(new Event('online'))
    vi.advanceTimersByTime(60_000)
    expect(factory.sockets).toHaveLength(3)

    socket.connect()
    factory.last.open()
    expect(factory.last.frames).toEqual([join('doc:1')])
  })

  it('closes at once when reconnect is disabled', () => {
    const { socket, factory } = connected({ reconnect: false })
    factory.last.close(1006)
    expect(socket.getStatus()).toBe('closed')
  })

  it('does not reconnect after an intentional disconnect', () => {
    const open = connected()
    open.socket.disconnect()
    const waiting = connected()
    waiting.factory.last.close(1006)
    waiting.socket.disconnect()

    globalThis.dispatchEvent(new Event('online'))
    vi.advanceTimersByTime(60_000)
    expect(open.factory.sockets).toHaveLength(1)
    expect(waiting.factory.sockets).toHaveLength(1)
    expect(waiting.socket.getStatus()).toBe('closed')
  })
})

describe('outbound queue', () => {
  it('flushes in FIFO order after the joins', () => {
    const { socket, factory } = setup()
    socket.send('ticker:btc', 'snapshot', { depth: 1 })
    socket.send('ticker:btc', 'snapshot', { depth: 2 })
    socket.subscribe('ticker:btc', {})
    expect(socket.getQueueSize()).toBe(2)
    socket.connect()
    factory.last.open()
    expect(factory.last.frames).toEqual([join('ticker:btc'), snapshot(1), snapshot(2)])
    expect(socket.getQueueSize()).toBe(0)
  })

  it('drops the oldest frame at maxQueueSize and rejects a dropped request', async () => {
    const { socket, factory } = setup({ maxQueueSize: 2 })
    const dropped = expect(socket.request('ticker:btc', 'snapshot', { depth: 0 })).rejects.toMatchObject({
      code: 'DISCONNECTED',
    })
    socket.send('ticker:btc', 'snapshot', { depth: 1 })
    socket.send('ticker:btc', 'snapshot', { depth: 2 })
    await dropped
    socket.connect()
    factory.last.open()
    expect(factory.last.frames).toEqual([snapshot(1), snapshot(2)])
  })

  it('throws when sending after disconnect()', () => {
    const { socket } = setup()
    socket.disconnect()
    expect(() => socket.send('ticker:btc', 'snapshot', { depth: 1 })).toThrow(TopicSocketError)
  })
})

describe('heartbeat', () => {
  const heartbeat = { intervalMs: 1000, timeoutMs: 200 }

  it('pings periodically and pong clears the timeout', () => {
    const { socket, factory } = connected({ heartbeat })
    for (let count = 1; count <= 3; count += 1) {
      vi.advanceTimersByTime(count === 1 ? 1000 : 900)
      expect(factory.last.frames).toHaveLength(count)
      factory.last.receive({ type: 'pong' })
      vi.advanceTimersByTime(100)
    }
    expect(factory.last.frames).toEqual([{ type: 'ping' }, { type: 'ping' }, { type: 'ping' }])
    expect(socket.getStatus()).toBe('open')
  })

  it('closes and reconnects when the pong is missed', () => {
    const { socket, factory } = connected({ heartbeat })
    const first = factory.last
    vi.advanceTimersByTime(1199)
    expect(first.readyState).toBe(1)
    vi.advanceTimersByTime(1)
    expect(first.closeCode).toBe(4000)
    expect(first.closeReason).toBe('Heartbeat timeout')
    expect(socket.getStatus()).toBe('reconnecting')
    vi.advanceTimersByTime(250)
    expect(factory.sockets).toHaveLength(2)
  })

  it('answers a server ping', () => {
    const { factory } = connected()
    factory.last.receive({ type: 'ping' })
    expect(factory.last.frames).toEqual([{ type: 'pong' }])
  })
})

describe('request', () => {
  function sentRef(frames: TopicFrame[]): string {
    const frame = frames.at(-1)
    if (frame?.type !== 'event' || frame.ref === undefined) throw new Error('No request was sent')
    return frame.ref
  }

  const request = (context: ReturnType<typeof setup>, options: RequestOptions = {}) =>
    context.socket.request('doc:1', 'snapshot', { depth: 1 }, options)

  it('resolves with an ok reply', async () => {
    const context = connected()
    const result = request(context)
    context.factory.last.receive({ type: 'reply', ref: sentRef(context.factory.last.frames), ok: true, payload: 42 })
    await expect(result).resolves.toBe(42)
  })

  it('rejects with REPLY_ERROR on an error reply', async () => {
    const context = connected()
    const result = request(context)
    context.factory.last.receive({
      type: 'reply',
      ref: sentRef(context.factory.last.frames),
      ok: false,
      error: 'not found',
    })
    await expect(result).rejects.toBeInstanceOf(TopicSocketError)
    await expect(result).rejects.toMatchObject({ code: 'REPLY_ERROR', message: 'not found' })
  })

  it('rejects with TIMEOUT', async () => {
    const context = connected()
    const result = expect(request(context, { timeoutMs: 100 })).rejects.toMatchObject({ code: 'TIMEOUT' })
    await vi.advanceTimersByTimeAsync(100)
    await result
  })

  it('rejects with ABORTED, both mid-flight and pre-aborted', async () => {
    const context = connected()
    const controller = new AbortController()
    const result = request(context, { signal: controller.signal })
    controller.abort()
    await expect(result).rejects.toMatchObject({ code: 'ABORTED' })
    await expect(request(context, { signal: controller.signal })).rejects.toMatchObject({ code: 'ABORTED' })
    expect(context.factory.last.frames).toHaveLength(1)
  })

  it('rejects sent and queued requests with DISCONNECTED on disconnect()', async () => {
    const open = connected()
    const idle = setup()
    const sent = expect(request(open)).rejects.toMatchObject({ code: 'DISCONNECTED' })
    const queued = expect(request(idle)).rejects.toMatchObject({ code: 'DISCONNECTED' })
    open.socket.disconnect()
    idle.socket.disconnect()
    await Promise.all([sent, queued])
  })
})

describe('protocol adapter', () => {
  const adapter: ProtocolAdapter = {
    encode: (frame) => `custom|${JSON.stringify(frame)}`,
    decode: (data) => {
      if (typeof data !== 'string' || !data.startsWith('custom|')) throw new Error('bad frame')
      return JSON.parse(data.slice('custom|'.length)) as TopicFrame
    },
  }

  it('encodes and decodes through a custom adapter and reports failures', () => {
    const onProtocolError = vi.fn()
    const { socket, factory } = connected({ protocol: adapter, onProtocolError })
    const price = vi.fn()
    socket.subscribe('ticker:btc', { price })
    expect(factory.last.sent).toEqual([adapter.encode(join('ticker:btc'))])

    factory.last.receive(`custom|${JSON.stringify({ type: 'event', topic: 'ticker:btc', event: 'price', payload: { value: 3 } })}`)
    expect(price).toHaveBeenCalledExactlyOnceWith({ value: 3 })

    factory.last.receive('garbage')
    expect(onProtocolError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: 'PROTOCOL_ERROR' }))
  })
})
