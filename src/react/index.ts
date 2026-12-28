import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createTopicSocket } from '../core/socket'
import type { SocketStatus, TopicHandlers, TopicSocket, TopicSocketOptions } from '../core/types'

const useCommitEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect
const getServerSnapshot = (): SocketStatus => 'idle'

export function useTopicSocket<
  TIncoming extends object = Record<string, unknown>,
  TOutgoing extends object = Record<string, unknown>,
>(options: TopicSocketOptions): TopicSocket<TIncoming, TOutgoing> {
  const key = String(options.url)
  const create = () => ({ key, mounts: 0, socket: createTopicSocket<TIncoming, TOutgoing>(options) })
  const [entry, setEntry] = useState(create)
  // A new URL (another account or token) must never keep the old connection.
  if (entry.key !== key) setEntry(create())

  useEffect(() => {
    entry.mounts += 1
    entry.socket.connect()
    return () => {
      entry.mounts -= 1
      // Strict Mode remounts synchronously, so only a real unmount is still at zero here.
      queueMicrotask(() => {
        if (entry.mounts === 0) entry.socket.disconnect()
      })
    }
  }, [entry])
  return entry.socket
}

export function useSocketStatus<TIncoming extends object, TOutgoing extends object>(
  socket: TopicSocket<TIncoming, TOutgoing>,
): SocketStatus {
  return useSyncExternalStore(socket.onStatusChange, socket.getStatus, getServerSnapshot)
}

export function useTopic<TIncoming extends object, TOutgoing extends object>(
  socket: TopicSocket<TIncoming, TOutgoing>,
  topic: string | null | undefined,
  handlers: TopicHandlers<NoInfer<TIncoming>>,
  { enabled = true }: { enabled?: boolean } = {},
): void {
  const latest = useRef({ socket, topic, handlers, enabled })
  useCommitEffect(() => {
    latest.current = { socket, topic, handlers, enabled }
  }, [socket, topic, handlers, enabled])

  useEffect(() => {
    if (!enabled || topic == null) return
    const isCurrent = () =>
      latest.current.enabled && latest.current.socket === socket && latest.current.topic === topic
    const forwardingHandlers = new Proxy<TopicHandlers<TIncoming>>({}, {
      get: (_target, key) => (isCurrent() ? Reflect.get(latest.current.handlers, key) : undefined),
      getOwnPropertyDescriptor(_target, key) {
        if (!isCurrent()) return undefined
        const descriptor = Object.getOwnPropertyDescriptor(latest.current.handlers, key)
        return descriptor && { ...descriptor, configurable: true }
      },
    })
    return socket.subscribe(topic, forwardingHandlers)
  }, [socket, topic, enabled])
}
