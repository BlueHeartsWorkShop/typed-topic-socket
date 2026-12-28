import { describe, expect, it, vi } from 'vitest'
import { get } from 'svelte/store'
import { createTopicSocket } from '../src'
import { createStatusStore, createTopicStore } from '../src/svelte'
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
  const receive = (value: number) =>
    factory.last.receive({ type: 'event', topic: 'ticker:btc', event: 'price', payload: { value } })
  return { socket, factory, receive }
}

describe('createStatusStore', () => {
  it('emits the current status immediately and then changes', () => {
    const { socket } = openSocket()
    const store = createStatusStore(socket)
    const run = vi.fn()
    const unsubscribe = store.subscribe(run)
    socket.disconnect()
    unsubscribe()
    socket.connect()

    expect(run.mock.calls).toEqual([['open'], ['closed']])
    expect(get(store)).toBe('connecting')
  })
})

describe('createTopicStore', () => {
  it('subscribes on the first reader and leaves after the last', () => {
    const { socket, factory } = openSocket()
    const store = createTopicStore(socket, 'ticker:btc', 'price', { value: 0 })
    expect(socket.getSubscriberCount('ticker:btc')).toBe(0)

    const first = store.subscribe(() => {})
    const second = store.subscribe(() => {})
    expect(socket.getSubscriberCount('ticker:btc')).toBe(1)

    first()
    first()
    expect(socket.getSubscriberCount('ticker:btc')).toBe(1)
    second()
    expect(factory.last.frames).toEqual([
      { type: 'join', topic: 'ticker:btc' },
      { type: 'leave', topic: 'ticker:btc' },
    ])
  })

  it('replaces the value with each payload in direct mode', () => {
    const { socket, receive } = openSocket()
    const store = createTopicStore(socket, 'ticker:btc', 'price', { value: 0 })
    const first = vi.fn()
    const second = vi.fn()
    const stopFirst = store.subscribe(first)
    receive(1)
    const stopSecond = store.subscribe(second)
    receive(2)

    expect(first.mock.calls).toEqual([[{ value: 0 }], [{ value: 1 }], [{ value: 2 }]])
    expect(second.mock.calls).toEqual([[{ value: 1 }], [{ value: 2 }]])
    stopFirst()
    stopSecond()
  })

  it('accumulates with a reducer and keeps state across resubscribes', () => {
    const { socket, receive } = openSocket()
    const store = createTopicStore(socket, 'ticker:btc', 'price', 0, (total, { value }) => total + value)
    const run = vi.fn()
    const unsubscribe = store.subscribe(run)
    receive(2)
    receive(3)
    unsubscribe()
    receive(100)

    expect(run.mock.calls).toEqual([[0], [2], [5]])
    expect(get(store)).toBe(5)
    expect(socket.getSubscriberCount('ticker:btc')).toBe(0)
  })
})
