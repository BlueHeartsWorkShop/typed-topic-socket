import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createTopicSocket } from '../core/socket'
import type { SocketStatus, TopicHandlers, TopicSocket, TopicSocketOptions } from '../core/types'

const useCommitEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect
const getServerSnapshot = (): SocketStatus => 'idle'

export function useTopicSocket<
  TIncoming extends object = Record<string, unknown>,
  TOutgoing extends object = Record<string, unknown>,
>(options: TopicSocketOptions): TopicSocket<TIncoming, TOutgoing> {
  const [socket] = useState(() => createTopicSocket<TIncoming, TOutgoing>(options))
  useEffect(() => {
    socket.connect()
    return () => socket.disconnect()
  }, [socket])
  return socket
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
  const latest = useRef(handlers)
  useCommitEffect(() => {
    latest.current = handlers
  }, [handlers])

  useEffect(() => {
    if (!enabled || topic == null) return
    const forwardingHandlers = new Proxy<TopicHandlers<TIncoming>>({}, {
      get: (_target, key) => Reflect.get(latest.current, key),
      getOwnPropertyDescriptor(_target, key) {
        const descriptor = Object.getOwnPropertyDescriptor(latest.current, key)
        return descriptor && { ...descriptor, configurable: true }
      },
    })
    return socket.subscribe(topic, forwardingHandlers)
  }, [socket, topic, enabled])
}
