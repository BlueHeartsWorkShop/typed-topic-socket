import type { CloseEventLike, TopicSocketOptions } from '../core/types'

export type FieldTypePrimitive = 'string' | 'number' | 'boolean' | 'unknown' | 'null'

export type FieldTypeSpec =
  | FieldTypePrimitive
  | `${FieldTypePrimitive}?`
  | {
      type: 'object'
      properties?: Record<string, FieldTypeSpec>
      required?: string[]
    }
  | {
      type: 'array'
      items?: FieldTypeSpec
    }
  | {
      type: 'enum'
      values: (string | number | boolean)[]
    }

export interface TopicRequestSpec {
  request?: FieldTypeSpec
  response?: FieldTypeSpec
}

export interface TopicSpec {
  description?: string
  events?: Record<string, FieldTypeSpec>
  requests?: Record<string, TopicRequestSpec>
}

export interface ReconnectSpec {
  initialDelayMs?: number
  maxDelayMs?: number
  maxAttempts?: number
}

export interface HeartbeatSpec {
  intervalMs?: number
  timeoutMs?: number
}

export interface TopicSocketSpec {
  version?: 1
  url?: string
  reconnect?: false | ReconnectSpec
  heartbeat?: false | HeartbeatSpec
  maxQueueSize?: number
  requestTimeoutMs?: number
  topics: Record<string, TopicSpec>
}

export interface TopicSocketSpecBindings {
  url?: string
  createWebSocket?: TopicSocketOptions['createWebSocket']
  protocol?: TopicSocketOptions['protocol']
  onProtocolError?: TopicSocketOptions['onProtocolError']
  onError?: TopicSocketOptions['onError']
  shouldReconnect?: (event: CloseEventLike) => boolean
}

export interface SpecValidationIssue {
  readonly path: string
  readonly code: string
  readonly message: string
}

export class TopicSocketSpecError extends Error {
  readonly issues: readonly SpecValidationIssue[]

  constructor(message: string, issues: readonly SpecValidationIssue[]) {
    super(message)
    this.name = 'TopicSocketSpecError'
    this.issues = issues
  }
}
