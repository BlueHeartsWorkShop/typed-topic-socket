import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTopicSocket } from '../src'
import { useSocketStatus, useTopic, useTopicSocket } from '../src/react'
import { createMockFactory } from './mock-websocket'

type Incoming = { price: { value: number } }

function openSocket() {
  const factory = createMockFactory()
  const socket = createTopicSocket<Incoming>({
    url: 'ws://test.invalid',
    createWebSocket: factory.createWebSocket,
    heartbeat: false,
  })
  socket.connect()
  factory.last.open()
  return { socket, factory }
}

const price = (topic: string, value: number) =>
  ({ type: 'event', topic, event: 'price', payload: { value } }) as const

afterEach(cleanup)

describe('useTopicSocket and useSocketStatus', () => {
  it('connects on mount, keeps one socket, and disconnects on unmount', async () => {
    const factory = createMockFactory()
    const view = renderHook(() => {
      const socket = useTopicSocket({
        url: 'ws://test.invalid',
        createWebSocket: factory.createWebSocket,
        heartbeat: false,
      })
      return { socket, status: useSocketStatus(socket) }
    })
    const { socket } = view.result.current
    expect(view.result.current.status).toBe('connecting')

    act(() => factory.last.open())
    expect(view.result.current.status).toBe('open')

    view.rerender()
    expect(view.result.current.socket).toBe(socket)
    expect(factory.sockets).toHaveLength(1)

    view.unmount()
    await Promise.resolve()
    expect(socket.getStatus()).toBe('closed')
    expect(factory.last.readyState).toBe(3)
  })
})

describe('useTopic', () => {
  it('ref-counts two components on the same topic', () => {
    const { socket, factory } = openSocket()
    const first = renderHook(() => useTopic(socket, 'ticker:btc', {}))
    const second = renderHook(() => useTopic(socket, 'ticker:btc', {}))
    expect(socket.getSubscriberCount('ticker:btc')).toBe(2)

    first.unmount()
    expect(factory.last.frames).toEqual([{ type: 'join', topic: 'ticker:btc' }])
    second.unmount()
    expect(factory.last.frames).toEqual([
      { type: 'join', topic: 'ticker:btc' },
      { type: 'leave', topic: 'ticker:btc' },
    ])
  })

  it('switches topics and skips nullish topics', () => {
    const { socket } = openSocket()
    const view = renderHook(({ topic }: { topic: string | null }) => useTopic(socket, topic, {}), {
      initialProps: { topic: 'doc:1' as string | null },
    })
    expect(socket.getActiveTopics()).toEqual(['doc:1'])
    view.rerender({ topic: 'doc:2' })
    expect(socket.getActiveTopics()).toEqual(['doc:2'])
    view.rerender({ topic: null })
    expect(socket.getActiveTopics()).toEqual([])
  })

  it('honours enabled', () => {
    const { socket } = openSocket()
    const view = renderHook(({ enabled }) => useTopic(socket, 'notifications', {}, { enabled }), {
      initialProps: { enabled: false },
    })
    expect(socket.getActiveTopics()).toEqual([])
    view.rerender({ enabled: true })
    expect(socket.getActiveTopics()).toEqual(['notifications'])
    view.rerender({ enabled: false })
    expect(socket.getActiveTopics()).toEqual([])
  })

  it('uses the latest handler without re-subscribing', () => {
    const { socket, factory } = openSocket()
    const first = vi.fn()
    const second = vi.fn()
    const view = renderHook(({ handler }) => useTopic(socket, 'ticker:btc', { price: handler }), {
      initialProps: { handler: first },
    })
    view.rerender({ handler: second })
    act(() => factory.last.receive(price('ticker:btc', 5)))

    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledExactlyOnceWith({ value: 5 })
    expect(factory.last.frames).toEqual([{ type: 'join', topic: 'ticker:btc' }])
  })
})
