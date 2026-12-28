import { defaultJsonProtocolAdapter } from './protocol'
import { TopicSocketError } from './types'
import type {
  EventName,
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
}

const OPEN = 1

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
  } = options
  const maxQueueSize = nonNegativeInteger(options.maxQueueSize ?? 100, 'maxQueueSize')
  const requestTimeout = nonNegativeInteger(options.requestTimeoutMs ?? 10_000, 'requestTimeoutMs')
  const initialDelay = reconnect === false ? 0 : nonNegativeInteger(reconnect.initialDelayMs ?? 500, 'initialDelayMs')
  const maxDelay = reconnect === false ? 0 : nonNegativeInteger(reconnect.maxDelayMs ?? 30_000, 'maxDelayMs')
  const maxAttempts = reconnect === false || reconnect.maxAttempts === undefined
    ? Infinity
    : nonNegativeInteger(reconnect.maxAttempts, 'maxAttempts')
  const heartbeatInterval =heartbeat === false ? 0 : nonNegativeInteger(heartbeat.intervalMs ?? 25_000, 'intervalMs')
  const heartbeatTimeout = heartbeat === false ? 0 : nonNegativeInteger(heartbeat.timeoutMs ?? 10_000, 'timeoutMs')

  const topics = new Map<string, Set<{ handlers: TopicHandlers<TIncoming> }>>()
  const statusListeners = new Set<(status: SocketStatus) => void>()
  const pending = new Map<string, PendingRequest>()
  const queue: EventFrame[] = []
  let status: SocketStatus = 'idle'
  let connection: Connection | undefined
  let generation = 0
  let nextRef = 0
  let retryAttempt = 0
  let reconnectTimer: Timer | undefined
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined
  let pongTimer: Timer | undefined

  function setStatus(next: SocketStatus): void {
    if (status === next) return
    status = next
    for (const listener of [...statusListeners]) {
      if (status !== next) break
      if (statusListeners.has(listener)) notify(() => listener(next))
    }
  }

  function reportProtocolError(error: TopicSocketError): void {
    if (onProtocolError) notify(() => onProtocolError(error))
  }

  function write(transport: SocketTransport, frame: TopicFrame): void {
    let data: ReturnType<typeof protocol.encode>
    try {
      data = protocol.encode(frame)
    } catch (error) {
      throw protocolError(error)
    }
    if (transport.readyState !== OPEN) throw disconnected()
    try {
      transport.send(data)
    } catch (cause) {
      throw new TopicSocketError('DISCONNECTED', 'The socket could not send a frame', { cause })
    }
  }

  function writeControl(transport: SocketTransport, frame: TopicFrame): void {
    try {
      write(transport, frame)
    } catch (error) {
      if (error instanceof TopicSocketError && error.code === 'PROTOCOL_ERROR') {
        reportProtocolError(error)
      }
    }
  }

  function takeRequest(ref: string): PendingRequest | undefined {
    const request = pending.get(ref)
    if (request) {
      pending.delete(ref)
      request.cleanup()
      if (!request.sent) {
        const index = queue.findIndex((frame) => frame.ref === ref)
        if (index !== -1) queue.splice(index, 1)
      }
    }
    return request
  }

  function rejectRequest(ref: string, error: TopicSocketError): void {
    takeRequest(ref)?.reject(error)
  }

  function sendFrame(transport: SocketTransport, frame: EventFrame): void {
    const request = frame.ref === undefined ? undefined : pending.get(frame.ref)
    if (request) request.sent = true
    write(transport, frame)
  }

  function sendOrQueue(frame: EventFrame): void {
    if (status === 'closed') throw disconnected()
    if (status === 'open' && connection?.transport.readyState === OPEN) {
      sendFrame(connection.transport, frame)
      return
    }
    if (maxQueueSize === 0) {
      throw new TopicSocketError('DISCONNECTED', 'The outbound queue is disabled')
    }
    if (queue.length === maxQueueSize) {
      const dropped = queue.shift()
      if (dropped?.ref !== undefined) {
        rejectRequest(dropped.ref, new TopicSocketError('DISCONNECTED', 'The outbound queue is full'))
      }
    }
    queue.push(frame)
  }

  function clearPongTimer(): void {
    clearTimeout(pongTimer)
    pongTimer = undefined
  }

  function stopHeartbeat(): void {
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

  function scheduleReconnect(): void {
    if (reconnect === false || retryAttempt >= maxAttempts) {
      stopReconnect()
      queue.length = 0
      for (const ref of pending.keys()) rejectRequest(ref, disconnected())
      setStatus('closed')
      return
    }
    const ceiling = Math.min(maxDelay, initialDelay * 2 ** Math.min(retryAttempt, 53))
    retryAttempt += 1
    reconnectTimer = setTimeout(recoverOnline, Math.floor(Math.random() * ceiling))
    globalThis.addEventListener?.('online', recoverOnline)
    setStatus('reconnecting')
  }

  function receive(transport: SocketTransport, data: unknown): void {
    let frame: TopicFrame
    try {
      frame = protocol.decode(data)
    } catch (error) {
      reportProtocolError(protocolError(error))
      return
    }

    switch (frame.type) {
      case 'pong':
        clearPongTimer()
        break
      case 'ping':
        writeControl(transport, { type: 'pong' })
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
          if (!subscribers.has(subscriber) || !Object.hasOwn(subscriber.handlers, event)) continue
          const handler = subscriber.handlers[eventName]
          if (handler) notify(() => handler(payload as TIncoming[typeof eventName]))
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
    } catch {
      if (attempt === generation) scheduleReconnect()
      return
    }
    if (attempt !== generation) {
      transport.close()
      return
    }

    const current: Connection = {
      transport,
      detach() {
        transport.removeEventListener('open', onOpen)
        transport.removeEventListener('message', onMessage)
        transport.removeEventListener('close', onClose)
      },
    }
    connection = current

    function onOpen(): void {
      if (connection !== current) return
      transport.removeEventListener('open', onOpen)
      retryAttempt = 0
      for (const topic of topics.keys()) {
        if (connection !== current) return
        writeControl(transport, { type: 'join', topic })
      }
      while (connection === current && transport.readyState === OPEN && queue.length > 0) {
        const frame = queue.shift()
        if (!frame) break
        try {
          sendFrame(transport, frame)
        } catch (error) {
          if (!(error instanceof TopicSocketError)) throw error
          if (frame.ref !== undefined) rejectRequest(frame.ref, error)
          else if (error.code === 'PROTOCOL_ERROR') reportProtocolError(error)
        }
      }
      if (connection !== current || transport.readyState !== OPEN) return
      if (heartbeat !== false) {
        heartbeatTimer = setInterval(() => {
          if (connection !== current || transport.readyState !== OPEN || pongTimer !== undefined) return
          pongTimer = setTimeout(() => {
            if (connection === current) transport.close(4000, 'Heartbeat timeout')
          }, heartbeatTimeout)
          writeControl(transport, { type: 'ping' })
        }, heartbeatInterval)
      }
      setStatus('open')
    }

    function onMessage(event: MessageEvent<unknown>): void {
      if (connection === current) receive(transport, event.data)
    }

    function onClose(): void {
      if (connection !== current) return
      connection = undefined
      current.detach()
      stopHeartbeat()
      for (const [ref, request] of pending) {
        if (request.sent) rejectRequest(ref, disconnected())
      }
      scheduleReconnect()
    }

    transport.addEventListener('open', onOpen)
    transport.addEventListener('message', onMessage)
    transport.addEventListener('close', onClose)
    if (transport.readyState === OPEN) onOpen()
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
    stopHeartbeat()
    const current = connection
    connection = undefined
    queue.length = 0
    for (const ref of pending.keys()) rejectRequest(ref, disconnected())
    try {
      if (current) {
        current.detach()
        current.transport.close()
      }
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
        if (status === 'open' && connection) writeControl(connection.transport, { type: 'leave', topic })
      }
    }

    signal?.addEventListener('abort', unsubscribe, { once: true })
    if (!existing && status === 'open' && connection) {
      writeControl(connection.transport, { type: 'join', topic })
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
      nonNegativeInteger(timeoutMs, 'timeoutMs')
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
