import { onScopeDispose, readonly, shallowRef, toValue, watch } from 'vue'
import type { MaybeRefOrGetter, Ref } from 'vue'
import { createTopicSocket } from '../core/socket'
import type { SocketStatus, TopicHandlers, TopicSocket, TopicSocketOptions } from '../core/types'

export function useTopicSocket<
  TIncoming extends object = Record<string, unknown>,
  TOutgoing extends object = Record<string, unknown>,
>(options: TopicSocketOptions): TopicSocket<TIncoming, TOutgoing> {
  const socket = createTopicSocket<TIncoming, TOutgoing>(options)
  onScopeDispose(() => socket.disconnect())
  socket.connect()
  return socket
}

export function useSocketStatus<TIncoming extends object, TOutgoing extends object>(
  socket: TopicSocket<TIncoming, TOutgoing>,
): Readonly<Ref<SocketStatus>> {
  const status = shallowRef(socket.getStatus())
  const unsubscribe = socket.onStatusChange((next) => { status.value = next })
  onScopeDispose(unsubscribe)
  return readonly(status)
}

export function useTopic<TIncoming extends object, TOutgoing extends object>(
  socket: TopicSocket<TIncoming, TOutgoing>,
  topic: MaybeRefOrGetter<string | null | undefined>,
  handlers: TopicHandlers<NoInfer<TIncoming>>,
  { enabled = true }: { enabled?: MaybeRefOrGetter<boolean> } = {},
): void {
  const stop = watch(
    [() => toValue(topic), () => toValue(enabled)],
    ([name, active], _previous, onCleanup) => {
      if (active && name != null) onCleanup(socket.subscribe(name, handlers))
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(stop)
}
