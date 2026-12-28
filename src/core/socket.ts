import { defaultJsonProtocolAdapter } from './protocol'
import { TopicSocketError } from './types'
import type {
  CloseEventLike,
  EventName,
  ProtocolAdapter,
  RequestOptions,
  SocketStatus,
  SocketTransport,
  SubscriptionOptions,
  TopicFrame,
  TopicHandlers,
  TopicSocket,
  TopicSocketOptions,
} from './types'

type Timer = ReturnType<typeof setTimeout>
type EventFrame = Extract<TopicFrame, { type: 'event' }>

interface PendingRequest {
  sent: boolean
  resolve: (payload: unknown) => void
  reject: (error: TopicSocketError) => void
  cleanup: () => void
}

interface Connection {
  transport: SocketTransport
  detach: () => void
  abandon: () => void
  /** True once the open event was handled; joins and leaves are sent from then on. */
  live: boolean
  joined: Set<string>
}

interface QueuedFrame {
  data: ReturnType<ProtocolAdapter['encode']>
  ref: string | undefined
}

const OPEN = 1
const CLOSED = 3
/** Larger delays overflow the 32-bit timer and fire immediately. */
const MAX_TIMEOUT_MS = 2_147_483_647
const MAX_STABILITY_MS = 1000

function disconnected(): TopicSocketError {
  return new TopicSocketError('DISCONNECTED', 'The socket is disconnected')
}

function protocolError(error: unknown): TopicSocketError {
  if (error instanceof TopicSocketError && error.code === 'PROTOCOL_ERROR') return error
  return new TopicSocketError('PROTOCOL_ERROR', 'The protocol adapter failed', { cause: error })
}

function notify(callback: () => void): void {
  try {
    callback()
  } catch (error) {
    // Surface listener errors without interrupting delivery or socket cleanup.
    queueMicrotask(() => { throw error })
  }
}

function nonNegativeInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer`)
  }
  return value
}

function duration(value: number, name: string, min = 0): number {
  nonNegativeInteger(value, name)
  if (value < min || value > MAX_TIMEOUT_MS) {
    throw new RangeError(`${name} must be between ${min} and ${MAX_TIMEOUT_MS}`)
  }
  return value
}

export function createTopicSocket<
  TIncoming extends object = Record<string, unknown>,
  TOutgoing extends object = Record<string, unknown>,
>(options: TopicSocketOptions): TopicSocket<TIncoming, TOutgoing> {
  const {
    url,
    createWebSocket = (address) => new WebSocket(address),
    protocol = defaultJsonProtocolAdapter,
    reconnect = {},
    heartbeat = {},
    onProtocolError,
    onError,
  } = options
  const maxQueueSize = nonNegativeInteger(options.maxQueueSize ?? 100, 'maxQueueSize')
  const requestTimeout = duration(options.requestTimeoutMs ?? 10_000, 'requestTimeoutMs')
  const initialDelay = reconnect === false ? 0 : duration(reconnect.initialDelayMs ?? 500, 'initialDelayMs', 1)
  const maxDelay = reconnect === false ? 0 : duration(reconnect.maxDelayMs ?? 30_000, 'maxDelayMs', 1)
  const maxAttempts = reconnect === false || reconnect.maxAttempts === undefined
    ? Infinity
    : nonNegativeInteger(reconnect.maxAttempts, 'maxAttempts')
  const heartbeatInterval = heartbeat === false ? 0 : duration(heartbeat.intervalMs ?? 25_000, 'intervalMs', 1)
  const heartbeatTimeout = heartbeat === false ? 0 : duration(heartbeat.timeoutMs ?? 10_000, 'timeoutMs', 1)

  const topics = new Map<string, Set<{ handlers: TopicHandlers<TIncoming> }>>()
  const statusListeners = new Set<(status: SocketStatus) => void>()
  const pending = new Map<string, PendingRequest>()
  const queue: QueuedFrame[] = []
  let status: SocketStatus = 'idle'
  let statusEpoch = 0
  let connection: Connection | undefined
  let generation = 0
  let nextRef = 0
  let retryAttempt = 0
  let reconnectTimer: Timer | undefined
  let stableTimer: Timer | undefined
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined
  let pongTimer: Timer | undefined

  function setStatus(next: SocketStatus): void {
    if (status === next) return
    status = next
    // A listener may leave this status and come back; only the newest transition keeps notifying.
    const epoch = ++statusEpoch
    for (const listener of [...statusListeners]) {
      if (epoch !== statusEpoch) break
      if (statusListeners.has(listener)) notify(() => listener(next))
    }
  }

  function reportProtocolError(error: TopicSocketError): void {
    if (onProtocolError) notify(() => onProtocolError(error))
  }

  function reportError(error: unknown): void {
    try {
      onError?.(error)
    } catch {
      // A failing error reporter must not take the socket down with it.
    }
  }

  function encode(frame: TopicFrame): QueuedFrame['data'] {
    try {
      return protocol.encode(frame)
    } catch (error) {
      throw protocolError(error)
    }
  }

  function transmit(transport: SocketTransport, data: QueuedFrame['data']): void {
    if (transport.readyState !== OPEN) throw disconnected()
    try {
      transport.send(data)
    } catch (cause) {
      const error = new TopicSocketError('DISCONNECTED', 'The socket could not send a frame', { cause })
      reportError(error)
      throw error
    }
  }

  /** `failed` means the transport itself refused the frame. */
  function writeControl(transport: SocketTransport, frame: TopicFrame): 'sent' | 'skipped' | 'failed' {
    try {
      const data = encode(frame)
      if (transport.readyState !== OPEN) return 'skipped'
      transmit(transport, data)
      return 'sent'
    } catch (error) {
      if (error instanceof TopicSocketError && error.code === 'PROTOCOL_ERROR') {
        reportProtocolError(error)
        return 'skipped'
      }
      return 'failed'
    }
  }

  /** Returns false if the transport refused the join. */
  function join(current: Connection, topic: string): boolean {
    if (current.joined.has(topic)) return true
    current.joined.add(topic)
    const result = writeControl(current.transport, { type: 'join', topic })
    if (result !== 'sent') current.joined.delete(topic)
    return result !== 'failed'
  }

  function takeRequest(ref: string): PendingRequest | undefined {
    const request = pending.get(ref)
    if (request) {
      pending.delete(ref)
      request.cleanup()
      if (!request.sent) {
        const index = queue.findIndex((entry) => entry.ref === ref)
        if (index !== -1) queue.splice(index, 1)
      }
    }
    return request
  }

  function rejectRequest(ref: string, error: TopicSocketError): void {
    takeRequest(ref)?.reject(error)
  }

  function markSent(ref: string | undefined): PendingRequest | undefined {
    const request = ref === undefined ? undefined : pending.get(ref)
    if (request) request.sent = true
    return request
  }

  function sendOrQueue(frame: EventFrame): void {
    // Encode now so bad payloads fail here and later mutations cannot change a queued frame.
    const data = encode(frame)
    if (status === 'closed') throw disconnected()
    if (status === 'open' && connection?.transport.readyState === OPEN) {
      markSent(frame.ref)
      transmit(connection.transport, data)
      return
    }
    if (maxQueueSize === 0) {
      throw new TopicSocketError('DISCONNECTED', 'The outbound queue is disabled')
    }
    while (queue.length >= maxQueueSize) {
      const dropped = queue.shift()
      if (dropped?.ref !== undefined) {
        rejectRequest(dropped.ref, new TopicSocketError('DISCONNECTED', 'The outbound queue is full'))
      }
    }
    queue.push({ data, ref: frame.ref })
  }

  function clearPongTimer(): void {
    clearTimeout(pongTimer)
    pongTimer = undefined
  }

  function stopConnectionTimers(): void {
    clearTimeout(stableTimer)
    stableTimer = undefined
    clearInterval(heartbeatTimer)
    heartbeatTimer = undefined
    clearPongTimer()
  }

  function stopReconnect(): void {
    clearTimeout(reconnectTimer)
    reconnectTimer = undefined
    globalThis.removeEventListener?.('online', recoverOnline)
  }

  function recoverOnline(): void {
    if (status === 'reconnecting' && reconnectTimer !== undefined) {
      stopReconnect()
      startConnection('reconnecting')
    }
  }

  function closeForGood(): void {
    stopReconnect()
    queue.length = 0
    for (const ref of pending.keys()) rejectRequest(ref, disconnected())
    setStatus('closed')
  }

  function scheduleReconnect(): void {
    if (reconnect === false || retryAttempt >= maxAttempts) {
      closeForGood()
      return
    }
    const ceiling = Math.min(maxDelay, initialDelay * 2 ** Math.min(retryAttempt, 53))
    retryAttempt += 1
    reconnectTimer = setTimeout(recoverOnline, Math.floor(Math.random() * ceiling))
    globalThis.addEventListener?.('online', recoverOnline)
    setStatus('reconnecting')
  }

  function mayReconnect(event: CloseEventLike): boolean {
    if (reconnect === false || !reconnect.shouldReconnect) return true
    try {
      return reconnect.shouldReconnect(event) !== false
    } catch (error) {
      reportError(error)
      return true
    }
  }

  function receive(current: Connection, data: unknown): void {
    let frame: TopicFrame
    try {
      frame = protocol.decode(data)
      if (typeof frame !== 'object' || frame === null) {
        throw new TopicSocketError('PROTOCOL_ERROR', 'The protocol adapter returned an invalid frame')
      }
    } catch (error) {
      reportProtocolError(protocolError(error))
      return
    }
    if (connection !== current) return

    switch (frame.type) {
      case 'pong':
        clearPongTimer()
        retryAttempt = 0
        break
      case 'ping':
        writeControl(current.transport, { type: 'pong' })
        break
      case 'reply': {
        if (!pending.get(frame.ref)?.sent) break
        const request = takeRequest(frame.ref)
        if (frame.ok) {
          request?.resolve(frame.payload)
        } else {
          const message = typeof frame.error === 'string' ? frame.error : 'The request was rejected'
          request?.reject(new TopicSocketError('REPLY_ERROR', message, { cause: frame.error }))
        }
        break
      }
      case 'event': {
        const { topic, event, payload } = frame
        const subscribers = topics.get(topic)
        if (!subscribers) return
        const eventName = event as EventName<TIncoming>
        for (const subscriber of [...subscribers]) {
          if (connection !== current) break
          if (!subscribers.has(subscriber) || !Object.hasOwn(subscriber.handlers, event)) continue
          const handler = subscriber.handlers[eventName]
          if (typeof handler === 'function') notify(() => handler(payload as TIncoming[typeof eventName]))
        }
        break
      }
    }
  }

  function startConnection(next: 'connecting' | 'reconnecting'): void {
    const attempt = ++generation
    setStatus(next)
    if (attempt !== generation) return

    let transport: SocketTransport
    try {
      transport = createWebSocket(url)
    } catch (error) {
      reportError(error)
      if (attempt === generation) scheduleReconnect()
      return
    }

    const current: Connection = {
      transport,
      live: false,
      joined: new Set(),
      detach() {
        transport.removeEventListener('open', onOpen)
        transport.removeEventListener('message', onMessage)
        transport.removeEventListener('close', onClose)
      },
      abandon() {
        abandon()
      },
    }

    // Never removed: Node `ws` crashes the process on an 'error' event without a listener,
    // including errors emitted after close().
    transport.addEventListener('error', (event) => {
      if (connection === current) reportError(event)
    })

    if (attempt !== generation) {
      try {
        transport.close()
      } catch (error) {
        reportError(error)
      }
      return
    }
    connection = current

    function onOpen(): void {
      if (connection !== current || current.live) return
      transport.removeEventListener('open', onOpen)
      current.live = true
      for (const topic of topics.keys()) {
        if (connection !== current) return
        if (!join(current, topic)) {
          abandon()
          return
        }
      }
      while (connection === current && transport.readyState === OPEN && queue.length > 0) {
        const entry = queue.shift()
        if (!entry) break
        const request = markSent(entry.ref)
        try {
          transmit(transport, entry.data)
        } catch {
          const wanted = entry.ref === undefined || pending.has(entry.ref)
          if (status !== 'closed' && wanted) {
            if (request) request.sent = false
            queue.unshift(entry)
            while (queue.length > maxQueueSize) {
              const dropped = queue.pop()
              if (dropped?.ref !== undefined) {
                rejectRequest(dropped.ref, new TopicSocketError('DISCONNECTED', 'The outbound queue is full'))
              }
            }
          }
          abandon()
          return
        }
      }
      if (connection !== current || transport.readyState !== OPEN) return
      if (reconnect !== false) {
        // Reset the backoff only once the connection proves stable, not on open.
        stableTimer = setTimeout(() => { retryAttempt = 0 }, Math.min(initialDelay, MAX_STABILITY_MS))
      }
      if (heartbeat !== false) {
        heartbeatTimer = setInterval(() => {
          if (connection !== current || transport.readyState !== OPEN || pongTimer !== undefined) return
          pongTimer = setTimeout(() => abandon(4000, 'Heartbeat timeout'), heartbeatTimeout)
          const result = writeControl(transport, { type: 'ping' })
          if (result !== 'sent') {
            clearPongTimer()
            if (result === 'failed') abandon()
          }
        }, heartbeatInterval)
      }
      setStatus('open')
    }

    function onMessage(event: MessageEvent<unknown>): void {
      if (connection === current) receive(current, event.data)
    }

    /** `event` is absent when the client gave up on the transport itself. */
    function onClose(event?: CloseEventLike): void {
      if (connection !== current) return
      connection = undefined
      current.detach()
      stopConnectionTimers()
      for (const [ref, request] of pending) {
        if (request.sent) rejectRequest(ref, disconnected())
      }
      const closedGeneration = generation
      const retry = !event || mayReconnect(event)
      if (closedGeneration !== generation) return
      if (retry) scheduleReconnect()
      else closeForGood()
    }

    /** Close without waiting for the close event, which a half-open connection may never deliver. */
    function abandon(code?: number, reason?: string): void {
      if (connection !== current) return
      current.detach()
      try {
        transport.close(code, reason)
      } catch (error) {
        reportError(error)
      }
      onClose()
    }

    transport.addEventListener('open', onOpen)
    transport.addEventListener('message', onMessage)
    transport.addEventListener('close', onClose)
    if (transport.readyState === OPEN) onOpen()
    else if (transport.readyState === CLOSED) onClose()
  }

  function connect(): void {
    if (status === 'idle' || status === 'closed') {
      retryAttempt = 0
      startConnection('connecting')
    }
  }

  function disconnect(): void {
    generation += 1
    stopReconnect()
    stopConnectionTimers()
    const current = connection
    connection = undefined
    queue.length = 0
    for (const ref of pending.keys()) rejectRequest(ref, disconnected())
    try {
      if (current) {
        current.detach()
        current.transport.close()
      }
    } catch (error) {
      reportError(error)
    } finally {
      setStatus('closed')
    }
  }

  function subscribe(
    topic: string,
    handlers: TopicHandlers<TIncoming>,
    { signal }: SubscriptionOptions = {},
  ): () => void {
    if (signal?.aborted) return () => {}

    const existing = topics.get(topic)
    const subscribers = existing ?? new Set<{ handlers: TopicHandlers<TIncoming> }>()
    const subscriber = { handlers }
    subscribers.add(subscriber)
    topics.set(topic, subscribers)

    function unsubscribe(): void {
      if (!subscribers.delete(subscriber)) return
      signal?.removeEventListener('abort', unsubscribe)
      if (subscribers.size === 0) {
        topics.delete(topic)
        const active = connection
        if (active?.live && active.joined.delete(topic)) {
          if (writeControl(active.transport, { type: 'leave', topic }) === 'failed') {
            active.abandon()
          }
        }
      }
    }

    signal?.addEventListener('abort', unsubscribe, { once: true })
    if (!existing && connection?.live && !join(connection, topic)) {
      connection.abandon()
    }

    return unsubscribe
  }

  function request<Event extends EventName<TOutgoing>>(
    topic: string,
    event: Event,
    payload: TOutgoing[Event],
    { timeoutMs = requestTimeout, signal }: RequestOptions = {},
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new TopicSocketError('ABORTED', 'The request was aborted', { cause: signal.reason }))
        return
      }
      duration(timeoutMs, 'timeoutMs')
      const ref = String(++nextRef)
      const abort = () => {
        rejectRequest(ref, new TopicSocketError('ABORTED', 'The request was aborted', { cause: signal?.reason }))
      }
      const timer = setTimeout(() => {
        rejectRequest(ref, new TopicSocketError('TIMEOUT', 'The request timed out'))
      }, timeoutMs)
      pending.set(ref, {
        sent: false,
        resolve,
        reject,
        cleanup() {
          clearTimeout(timer)
          signal?.removeEventListener('abort', abort)
        },
      })
      signal?.addEventListener('abort', abort, { once: true })
      try {
        sendOrQueue({ type: 'event', topic, event, payload, ref })
      } catch (error) {
        takeRequest(ref)
        reject(error)
      }
    })
  }

  return {
    connect,
    disconnect,
    getStatus: () => status,
    onStatusChange(listener) {
      const registration = (next: SocketStatus) => listener(next)
      statusListeners.add(registration)
      return () => { statusListeners.delete(registration) }
    },
    getActiveTopics: () => [...topics.keys()],
    getSubscriberCount: (topic) => topics.get(topic)?.size ?? 0,
    getQueueSize: () => queue.length,
    subscribe,
    send(topic, event, payload) {
      sendOrQueue({ type: 'event', topic, event, payload })
    },
    request,
  }
}
