import { describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { createTopicSocket } from '../src'
import { useSocketStatus, useTopic, useTopicSocket } from '../src/vue'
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

describe('vue composables', () => {
  it('connects, tracks status, and disconnects with the scope', () => {
    const factory = createMockFactory()
    const scope = effectScope()
    const { socket, status } = scope.run(() => {
      const socket = useTopicSocket({
        url: 'ws://test.invalid',
        createWebSocket: factory.createWebSocket,
        heartbeat: false,
      })
      return { socket, status: useSocketStatus(socket) }
    })!
    expect(status.value).toBe('connecting')
    factory.last.open()
    expect(status.value).toBe('open')

    scope.stop()
    expect(socket.getStatus()).toBe('closed')
    expect(factory.last.readyState).toBe(3)
  })

  it('stops tracking status when its scope is disposed', () => {
    const { socket } = openSocket()
    const scope = effectScope()
    const status = scope.run(() => useSocketStatus(socket))!
    scope.stop()
    socket.disconnect()
    expect(status.value).toBe('open')
  })

  it('follows a ref topic and cleans up on dispose', () => {
    const { socket, factory } = openSocket()
    const topic = ref<string | null>('doc:1')
    const price = vi.fn()
    const scope = effectScope()
    scope.run(() => useTopic(socket, topic, { price }))
    expect(socket.getActiveTopics()).toEqual(['doc:1'])

    topic.value = 'doc:2'
    expect(socket.getActiveTopics()).toEqual(['doc:2'])
    factory.last.receive({ type: 'event', topic: 'doc:2', event: 'price', payload: { value: 2 } })
    expect(price).toHaveBeenCalledExactlyOnceWith({ value: 2 })

    topic.value = null
    expect(socket.getActiveTopics()).toEqual([])
    topic.value = 'doc:3'
    scope.stop()
    expect(socket.getActiveTopics()).toEqual([])
    topic.value = 'doc:4'
    expect(socket.getActiveTopics()).toEqual([])
  })

  it('accepts a getter topic and toggles enabled', () => {
    const { socket } = openSocket()
    const id = ref('cpu')
    const enabled = ref(false)
    const scope = effectScope()
    scope.run(() => useTopic(socket, () => `metrics:${id.value}`, {}, { enabled }))
    expect(socket.getActiveTopics()).toEqual([])

    enabled.value = true
    expect(socket.getActiveTopics()).toEqual(['metrics:cpu'])
    id.value = 'memory'
    expect(socket.getActiveTopics()).toEqual(['metrics:memory'])
    enabled.value = false
    expect(socket.getActiveTopics()).toEqual([])
    scope.stop()
  })

  it('does not subscribe during SSR when window is undefined', () => {
    const { socket } = openSocket()
    const originalWindow = globalThis.window
    vi.stubGlobal('window', undefined)
    try {
      const scope = effectScope()
      scope.run(() => useTopic(socket, 'doc:ssr', { price: vi.fn() }))
      expect(socket.getActiveTopics()).toEqual([])
      scope.stop()
    } finally {
      vi.stubGlobal('window', originalWindow)
    }
  })

  it('does not warn when called outside an effect scope', () => {
    const { socket } = openSocket()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      useTopic(socket, 'doc:unscoped', { price: vi.fn() })
      expect(socket.getActiveTopics()).toEqual(['doc:unscoped'])
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })
})
