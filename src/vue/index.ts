import {
  getCurrentInstance,
  getCurrentScope,
  onMounted,
  onScopeDispose,
  readonly,
  shallowRef,
  toValue,
  watch,
} from 'vue'
import type { MaybeRefOrGetter, Ref } from 'vue'
import { createTopicSocket } from '../core/socket'
import type { SocketStatus, TopicHandlers, TopicSocket, TopicSocketOptions } from '../core/types'

export function useTopicSocket<
  TIncoming extends object = Record<string, unknown>,
  TOutgoing extends object = Record<string, unknown>,
>(options: TopicSocketOptions): TopicSocket<TIncoming, TOutgoing> {
  const socket = createTopicSocket<TIncoming, TOutgoing>(options)
  let disposed = false
  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true
      socket.disconnect()
    })
  }
  // Mounted hooks do not run during SSR, so the server never opens a socket.
  if (getCurrentInstance()) {
    onMounted(() => {
      if (!disposed) socket.connect()
    })
  } else if (typeof window !== 'undefined') {
    socket.connect()
  }
  return socket
}

export function useSocketStatus<TIncoming extends object, TOutgoing extends object>(
  socket: TopicSocket<TIncoming, TOutgoing>,
): Readonly<Ref<SocketStatus>> {
  const status = shallowRef(socket.getStatus())
  if (typeof window !== 'undefined') {
    const unsubscribe = socket.onStatusChange((next) => { status.value = next })
    if (getCurrentScope()) onScopeDispose(unsubscribe)
  }
  return readonly(status)
}

export function useTopic<TIncoming extends object, TOutgoing extends object>(
  socket: TopicSocket<TIncoming, TOutgoing>,
  topic: MaybeRefOrGetter<string | null | undefined>,
  handlers: TopicHandlers<NoInfer<TIncoming>>,
  { enabled = true }: { enabled?: MaybeRefOrGetter<boolean> } = {},
): void {
  if (typeof window === 'undefined') return
  const stop = watch(
    [() => toValue(topic), () => toValue(enabled)],
    ([name, active], _previous, onCleanup) => {
      if (active && name != null) onCleanup(socket.subscribe(name, handlers))
    },
    { immediate: true, flush: 'sync' },
  )
  if (getCurrentScope()) onScopeDispose(stop)
}
