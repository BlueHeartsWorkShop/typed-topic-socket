export type SocketStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed'

export type TopicSocketErrorCode =
  | 'TIMEOUT'
  | 'ABORTED'
  | 'DISCONNECTED'
  | 'REPLY_ERROR'
  | 'PROTOCOL_ERROR'

export class TopicSocketError extends Error {
  constructor(
    readonly code: TopicSocketErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'TopicSocketError'
  }
}

export type EventName<Events extends object> = Extract<keyof Events, string>

export type TopicHandlers<Events extends object> = {
  [Event in EventName<Events>]?: (payload: Events[Event]) => void
}

export type TopicFrame =
  | { type: 'join' | 'leave'; topic: string }
  | { type: 'event'; topic: string; event: string; payload: unknown; ref?: string }
  | { type: 'ping' | 'pong' }
  | { type: 'reply'; ref: string; ok: true; payload?: unknown }
  | { type: 'reply'; ref: string; ok: false; error?: unknown }

export interface ProtocolAdapter {
  encode(frame: TopicFrame): string | ArrayBufferLike | Blob | ArrayBufferView
  decode(data: unknown): TopicFrame
}

export type SocketTransport = Pick<
  WebSocket,
  'readyState' | 'send' | 'close' | 'addEventListener' | 'removeEventListener'
>

export interface CloseEventLike {
  code: number
  reason: string
  wasClean?: boolean
}

export interface ReconnectOptions {
  initialDelayMs?: number
  maxDelayMs?: number
  maxAttempts?: number
  /** Return false to stop reconnecting after a close event, for example on an auth failure. */
  shouldReconnect?: (event: CloseEventLike) => boolean
}

export interface TopicSocketOptions {
  url: string | URL
  createWebSocket?: (url: string | URL) => SocketTransport
  protocol?: ProtocolAdapter
  reconnect?: false | ReconnectOptions
  heartbeat?: false | { intervalMs?: number; timeoutMs?: number }
  maxQueueSize?: number
  requestTimeoutMs?: number
  onProtocolError?: (error: TopicSocketError) => void
  /** Connection failures, transport error events, and send failures. */
  onError?: (error: unknown) => void
}

export interface SubscriptionOptions {
  signal?: AbortSignal
}

export interface RequestOptions extends SubscriptionOptions {
  timeoutMs?: number
}

export interface TopicSocket<
  TIncoming extends object = Record<string, unknown>,
  TOutgoing extends object = Record<string, unknown>,
> {
  connect(): void
  disconnect(): void
  getStatus(): SocketStatus
  onStatusChange(listener: (status: SocketStatus) => void): () => void
  getActiveTopics(): string[]
  getSubscriberCount(topic: string): number
  getQueueSize(): number
  subscribe(topic: string, handlers: TopicHandlers<TIncoming>, options?: SubscriptionOptions): () => void
  send<Event extends EventName<TOutgoing>>(topic: string, event: Event, payload: TOutgoing[Event]): void
  request<Event extends EventName<TOutgoing>>(
    topic: string,
    event: Event,
    payload: TOutgoing[Event],
    options?: RequestOptions,
  ): Promise<unknown>
}
