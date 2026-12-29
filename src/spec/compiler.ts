import { createTopicSocket } from '../core/socket'
import type { ReconnectOptions, TopicSocket, TopicSocketOptions } from '../core/types'
import { TopicSocketSpecError } from './types'
import type { HeartbeatSpec, ReconnectSpec, TopicSocketSpec, TopicSocketSpecBindings } from './types'
import { validateTopicSocketSpec } from './validator'

function copyReconnect(reconnect: ReconnectSpec): ReconnectSpec {
  const result: ReconnectSpec = {}
  if (reconnect.initialDelayMs !== undefined) result.initialDelayMs = reconnect.initialDelayMs
  if (reconnect.maxDelayMs !== undefined) result.maxDelayMs = reconnect.maxDelayMs
  if (reconnect.maxAttempts !== undefined) result.maxAttempts = reconnect.maxAttempts
  return result
}

function copyHeartbeat(heartbeat: HeartbeatSpec): HeartbeatSpec {
  const result: HeartbeatSpec = {}
  if (heartbeat.intervalMs !== undefined) result.intervalMs = heartbeat.intervalMs
  if (heartbeat.timeoutMs !== undefined) result.timeoutMs = heartbeat.timeoutMs
  return result
}

export function createTopicSocketFromSpec<
  TIncoming extends object = Record<string, unknown>,
  TOutgoing extends object = Record<string, unknown>,
>(
  spec: TopicSocketSpec | unknown,
  overrides: TopicSocketSpecBindings = {},
): TopicSocket<TIncoming, TOutgoing> {
  const validated = validateTopicSocketSpec(spec)
  const url = overrides.url ?? validated.url
  if (typeof url !== 'string' || url.length === 0) {
    throw new TopicSocketSpecError('Invalid topic socket spec', [
      {
        path: '$.url',
        code: 'missing_url',
        message: 'A url must be provided in the spec or overrides',
      },
    ])
  }

  const options: TopicSocketOptions = { url }

  if (validated.reconnect === false) {
    options.reconnect = false
  } else {
    const reconnect: ReconnectOptions = validated.reconnect ? copyReconnect(validated.reconnect) : {}
    if (overrides.shouldReconnect) reconnect.shouldReconnect = overrides.shouldReconnect
    if (Object.keys(reconnect).length > 0) options.reconnect = reconnect
  }

  if (validated.heartbeat === false) {
    options.heartbeat = false
  } else if (validated.heartbeat) {
    options.heartbeat = copyHeartbeat(validated.heartbeat)
  }

  if (validated.maxQueueSize !== undefined) options.maxQueueSize = validated.maxQueueSize
  if (validated.requestTimeoutMs !== undefined) options.requestTimeoutMs = validated.requestTimeoutMs
  if (overrides.createWebSocket) options.createWebSocket = overrides.createWebSocket
  if (overrides.protocol) options.protocol = overrides.protocol
  if (overrides.onProtocolError) options.onProtocolError = overrides.onProtocolError
  if (overrides.onError) options.onError = overrides.onError

  return createTopicSocket<TIncoming, TOutgoing>(options)
}
