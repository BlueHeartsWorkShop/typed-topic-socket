import type { EventName, SocketStatus, TopicHandlers, TopicSocket } from '../core/types'

export interface Readable<Value> {
  subscribe(run: (value: Value) => void): () => void
}

export function createStatusStore<TIncoming extends object, TOutgoing extends object>(
  socket: TopicSocket<TIncoming, TOutgoing>,
): Readable<SocketStatus> {
  return {
    subscribe(run) {
      const unsubscribe = socket.onStatusChange(run)
      try {
        run(socket.getStatus())
      } catch (error) {
        unsubscribe()
        throw error
      }
      return unsubscribe
    },
  }
}

export function createTopicStore<
  TIncoming extends object,
  TOutgoing extends object,
  Event extends EventName<TIncoming>,
>(
  socket: TopicSocket<TIncoming, TOutgoing>,
  topic: string,
  event: Event,
  initialValue: NoInfer<TIncoming[Event]>,
): Readable<TIncoming[Event]>

export function createTopicStore<
  TIncoming extends object,
  TOutgoing extends object,
  Event extends EventName<TIncoming>,
  State,
>(
  socket: TopicSocket<TIncoming, TOutgoing>,
  topic: string,
  event: Event,
  initialValue: State,
  reducer: (state: State, payload: TIncoming[Event]) => State,
): Readable<State>

export function createTopicStore<
  TIncoming extends object,
  TOutgoing extends object,
  Event extends EventName<TIncoming>,
  State,
>(
  socket: TopicSocket<TIncoming, TOutgoing>,
  topic: string,
  event: Event,
  initialValue: State,
  reducer?: (state: State, payload: TIncoming[Event]) => State,
): Readable<State> {
  const subscribers = new Set<(value: State) => void>()
  let value = initialValue
  let stopTopic: (() => void) | undefined

  return {
    subscribe(run) {
      const subscriber = (next: State) => run(next)
      subscribers.add(subscriber)

      function unsubscribe(): void {
        if (subscribers.delete(subscriber) && subscribers.size === 0) {
          stopTopic?.()
          stopTopic = undefined
        }
      }

      try {
        if (subscribers.size === 1) {
          const handlers: TopicHandlers<TIncoming> = Object.create(null)
          handlers[event] = (payload) => {
            // The overload without a reducer uses the event payload as its state.
            value = reducer ? reducer(value, payload) : payload as unknown as State
            for (const listener of [...subscribers]) {
              if (!subscribers.has(listener)) continue
              try {
                listener(value)
              } catch (error) {
                // Surface the error without starving the remaining subscribers.
                queueMicrotask(() => { throw error })
              }
            }
          }
          stopTopic = socket.subscribe(topic, handlers)
        }
        run(value)
      } catch (error) {
        unsubscribe()
        throw error
      }
      return unsubscribe
    },
  }
}
