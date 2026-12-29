import { TopicSocketSpecError } from './types'
import type {
  FieldTypeSpec,
  HeartbeatSpec,
  ReconnectSpec,
  SpecValidationIssue,
  TopicRequestSpec,
  TopicSocketSpec,
  TopicSpec,
} from './types'

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const PRIMITIVE_FIELD_TYPES = new Map<string, FieldTypeSpec>([
  ['string', 'string'],
  ['number', 'number'],
  ['boolean', 'boolean'],
  ['unknown', 'unknown'],
  ['null', 'null'],
  ['string?', 'string?'],
  ['number?', 'number?'],
  ['boolean?', 'boolean?'],
  ['unknown?', 'unknown?'],
  ['null?', 'null?'],
])
const TOP_LEVEL_KEYS = new Set([
  'version',
  'url',
  'reconnect',
  'heartbeat',
  'maxQueueSize',
  'requestTimeoutMs',
  'topics',
])
const TOPIC_KEYS = new Set(['description', 'events', 'requests'])
const RECONNECT_KEYS = new Set(['initialDelayMs', 'maxDelayMs', 'maxAttempts'])
const HEARTBEAT_KEYS = new Set(['intervalMs', 'timeoutMs'])
const REQUEST_KEYS = new Set(['request', 'response'])
const FIELD_OBJECT_KEYS = new Set(['type', 'properties', 'required'])
const FIELD_ARRAY_KEYS = new Set(['type', 'items'])
const FIELD_ENUM_KEYS = new Set(['type', 'values'])

type PlainObject = Record<string, unknown>

function isPlainObject(value: unknown): value is PlainObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function hasOwn(target: object, key: string): boolean {
  return Object.hasOwn(target, key)
}

function setOwn(target: PlainObject, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

function joinPath(base: string, key: string | number): string {
  return typeof key === 'number' ? `${base}[${key}]` : `${base}.${key}`
}

function createContext() {
  const issues: SpecValidationIssue[] = []
  const seen = new WeakSet<object>()

  function add(path: string, code: string, message: string): void {
    issues.push({ path, code, message })
  }

  function scanForbidden(value: unknown, path: string): void {
    if (typeof value !== 'object' || value === null) return
    if (seen.has(value)) return
    seen.add(value)
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        scanForbidden(value[index], joinPath(path, index))
      }
      return
    }
    for (const key of Object.keys(value)) {
      const next = joinPath(path, key)
      if (FORBIDDEN_KEYS.has(key)) {
        add(next, 'prototype_pollution', `Forbidden key "${key}"`)
        continue
      }
      scanForbidden((value as PlainObject)[key], next)
    }
  }

  return { issues, add, scanForbidden }
}

type Context = ReturnType<typeof createContext>

function rejectUnknownKeys(
  value: PlainObject,
  allowed: Set<string>,
  path: string,
  ctx: Context,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      ctx.add(joinPath(path, key), 'unknown_key', `Unknown key "${key}"`)
    }
  }
}

function readNumber(
  value: unknown,
  path: string,
  ctx: Context,
  { integer = false }: { integer?: boolean } = {},
): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    ctx.add(path, 'invalid_number', 'Expected a finite number')
    return undefined
  }
  if (value < 0) {
    ctx.add(path, 'negative_number', 'Expected a non-negative number')
    return undefined
  }
  if (integer && !Number.isSafeInteger(value)) {
    ctx.add(path, 'invalid_number', 'Expected a non-negative safe integer')
    return undefined
  }
  return value
}

function readString(value: unknown, path: string, ctx: Context): string | undefined {
  if (typeof value !== 'string') {
    ctx.add(path, 'invalid_type', 'Expected a string')
    return undefined
  }
  return value
}

function validateReconnect(
  value: unknown,
  path: string,
  ctx: Context,
): false | ReconnectSpec | undefined {
  if (value === false) return false
  if (!isPlainObject(value)) {
    ctx.add(path, 'invalid_type', 'Expected false or an object')
    return undefined
  }
  rejectUnknownKeys(value, RECONNECT_KEYS, path, ctx)
  const result: ReconnectSpec = {}
  if (hasOwn(value, 'initialDelayMs')) {
    const delay = readNumber(value.initialDelayMs, joinPath(path, 'initialDelayMs'), ctx, { integer: true })
    if (delay !== undefined) result.initialDelayMs = delay
  }
  if (hasOwn(value, 'maxDelayMs')) {
    const delay = readNumber(value.maxDelayMs, joinPath(path, 'maxDelayMs'), ctx, { integer: true })
    if (delay !== undefined) result.maxDelayMs = delay
  }
  if (hasOwn(value, 'maxAttempts')) {
    const attempts = readNumber(value.maxAttempts, joinPath(path, 'maxAttempts'), ctx, { integer: true })
    if (attempts !== undefined) result.maxAttempts = attempts
  }
  return result
}

function validateHeartbeat(
  value: unknown,
  path: string,
  ctx: Context,
): false | HeartbeatSpec | undefined {
  if (value === false) return false
  if (!isPlainObject(value)) {
    ctx.add(path, 'invalid_type', 'Expected false or an object')
    return undefined
  }
  rejectUnknownKeys(value, HEARTBEAT_KEYS, path, ctx)
  const result: HeartbeatSpec = {}
  if (hasOwn(value, 'intervalMs')) {
    const interval = readNumber(value.intervalMs, joinPath(path, 'intervalMs'), ctx, { integer: true })
    if (interval !== undefined) result.intervalMs = interval
  }
  if (hasOwn(value, 'timeoutMs')) {
    const timeout = readNumber(value.timeoutMs, joinPath(path, 'timeoutMs'), ctx, { integer: true })
    if (timeout !== undefined) result.timeoutMs = timeout
  }
  return result
}

function validateFieldType(value: unknown, path: string, ctx: Context): FieldTypeSpec | undefined {
  if (typeof value === 'string') {
    const fieldType = PRIMITIVE_FIELD_TYPES.get(value)
    if (fieldType === undefined) {
      ctx.add(path, 'invalid_type', `Unknown field type "${value}"`)
      return undefined
    }
    return fieldType
  }
  if (!isPlainObject(value)) {
    ctx.add(path, 'invalid_type', 'Expected a field type string or object')
    return undefined
  }
  const type = hasOwn(value, 'type') ? value.type : undefined
  if (type === 'object') {
    rejectUnknownKeys(value, FIELD_OBJECT_KEYS, path, ctx)
    const result: Extract<FieldTypeSpec, { type: 'object' }> = { type: 'object' }
    if (hasOwn(value, 'properties')) {
      const propertiesPath = joinPath(path, 'properties')
      if (!isPlainObject(value.properties)) {
        ctx.add(propertiesPath, 'invalid_type', 'Expected an object of field types')
      } else {
        const properties: Record<string, FieldTypeSpec> = {}
        for (const key of Object.keys(value.properties)) {
          const fieldPath = joinPath(propertiesPath, key)
          const field = validateFieldType(value.properties[key], fieldPath, ctx)
          if (field !== undefined) setOwn(properties, key, field)
        }
        result.properties = properties
      }
    }
    if (hasOwn(value, 'required')) {
      const requiredPath = joinPath(path, 'required')
      if (!Array.isArray(value.required)) {
        ctx.add(requiredPath, 'invalid_type', 'Expected an array of property names')
      } else {
        const required: string[] = []
        for (let index = 0; index < value.required.length; index += 1) {
          const entry = value.required[index]
          if (typeof entry !== 'string') {
            ctx.add(joinPath(requiredPath, index), 'invalid_type', 'Expected a string')
          } else {
            required.push(entry)
          }
        }
        result.required = required
      }
    }
    return result
  }
  if (type === 'array') {
    rejectUnknownKeys(value, FIELD_ARRAY_KEYS, path, ctx)
    const result: Extract<FieldTypeSpec, { type: 'array' }> = { type: 'array' }
    if (hasOwn(value, 'items')) {
      const items = validateFieldType(value.items, joinPath(path, 'items'), ctx)
      if (items !== undefined) result.items = items
    }
    return result
  }
  if (type === 'enum') {
    rejectUnknownKeys(value, FIELD_ENUM_KEYS, path, ctx)
    const valuesPath = joinPath(path, 'values')
    if (!hasOwn(value, 'values')) {
      ctx.add(valuesPath, 'missing_key', 'Expected an array of enum values')
      return { type: 'enum', values: [] }
    }
    if (!Array.isArray(value.values)) {
      ctx.add(valuesPath, 'invalid_type', 'Expected an array of enum values')
      return { type: 'enum', values: [] }
    }
    const values: (string | number | boolean)[] = []
    for (let index = 0; index < value.values.length; index += 1) {
      const entry = value.values[index]
      const entryPath = joinPath(valuesPath, index)
      if (typeof entry === 'string' || typeof entry === 'boolean') {
        values.push(entry)
      } else if (typeof entry === 'number') {
        if (!Number.isFinite(entry)) ctx.add(entryPath, 'invalid_number', 'Expected a finite number')
        else values.push(entry)
      } else {
        ctx.add(entryPath, 'invalid_type', 'Expected a string, number, or boolean')
      }
    }
    return { type: 'enum', values }
  }
  ctx.add(
    hasOwn(value, 'type') ? joinPath(path, 'type') : path,
    'invalid_type',
    'Expected type "object", "array", or "enum"',
  )
  return undefined
}

function validateRequestSpec(value: unknown, path: string, ctx: Context): TopicRequestSpec | undefined {
  if (!isPlainObject(value)) {
    ctx.add(path, 'invalid_type', 'Expected an object')
    return undefined
  }
  rejectUnknownKeys(value, REQUEST_KEYS, path, ctx)
  const result: TopicRequestSpec = {}
  if (hasOwn(value, 'request')) {
    const request = validateFieldType(value.request, joinPath(path, 'request'), ctx)
    if (request !== undefined) result.request = request
  }
  if (hasOwn(value, 'response')) {
    const response = validateFieldType(value.response, joinPath(path, 'response'), ctx)
    if (response !== undefined) result.response = response
  }
  return result
}

function validateTopic(value: unknown, path: string, ctx: Context): TopicSpec | undefined {
  if (!isPlainObject(value)) {
    ctx.add(path, 'invalid_type', 'Expected an object')
    return undefined
  }
  rejectUnknownKeys(value, TOPIC_KEYS, path, ctx)
  const result: TopicSpec = {}
  if (hasOwn(value, 'description')) {
    const description = readString(value.description, joinPath(path, 'description'), ctx)
    if (description !== undefined) result.description = description
  }
  if (hasOwn(value, 'events')) {
    const eventsPath = joinPath(path, 'events')
    if (!isPlainObject(value.events)) {
      ctx.add(eventsPath, 'invalid_type', 'Expected an object of field types')
    } else {
      const events: Record<string, FieldTypeSpec> = {}
      for (const key of Object.keys(value.events)) {
        const eventPath = joinPath(eventsPath, key)
        const field = validateFieldType(value.events[key], eventPath, ctx)
        if (field !== undefined) setOwn(events, key, field)
      }
      result.events = events
    }
  }
  if (hasOwn(value, 'requests')) {
    const requestsPath = joinPath(path, 'requests')
    if (!isPlainObject(value.requests)) {
      ctx.add(requestsPath, 'invalid_type', 'Expected an object of request specs')
    } else {
      const requests: Record<string, TopicRequestSpec> = {}
      for (const key of Object.keys(value.requests)) {
        const request = validateRequestSpec(value.requests[key], joinPath(requestsPath, key), ctx)
        if (request !== undefined) setOwn(requests, key, request)
      }
      result.requests = requests
    }
  }
  return result
}

export function validateTopicSocketSpec(input: unknown): TopicSocketSpec {
  const ctx = createContext()
  ctx.scanForbidden(input, '$')
  if (ctx.issues.length > 0) {
    throw new TopicSocketSpecError('Invalid topic socket spec', ctx.issues)
  }
  if (!isPlainObject(input)) {
    throw new TopicSocketSpecError('Invalid topic socket spec', [
      { path: '$', code: 'invalid_type', message: 'Expected a spec object' },
    ])
  }

  rejectUnknownKeys(input, TOP_LEVEL_KEYS, '$', ctx)

  const result: TopicSocketSpec = { topics: {} }

  if (hasOwn(input, 'version')) {
    if (input.version !== 1) {
      ctx.add('$.version', 'invalid_version', 'Expected version 1')
    } else {
      result.version = 1
    }
  }

  if (hasOwn(input, 'url')) {
    const url = readString(input.url, '$.url', ctx)
    if (url !== undefined) {
      if (url.length === 0) ctx.add('$.url', 'empty_string', 'Expected a non-empty url')
      else result.url = url
    }
  }

  if (hasOwn(input, 'reconnect')) {
    const reconnect = validateReconnect(input.reconnect, '$.reconnect', ctx)
    if (reconnect !== undefined) result.reconnect = reconnect
  }

  if (hasOwn(input, 'heartbeat')) {
    const heartbeat = validateHeartbeat(input.heartbeat, '$.heartbeat', ctx)
    if (heartbeat !== undefined) result.heartbeat = heartbeat
  }

  if (hasOwn(input, 'maxQueueSize')) {
    const maxQueueSize = readNumber(input.maxQueueSize, '$.maxQueueSize', ctx, { integer: true })
    if (maxQueueSize !== undefined) result.maxQueueSize = maxQueueSize
  }

  if (hasOwn(input, 'requestTimeoutMs')) {
    const requestTimeoutMs = readNumber(input.requestTimeoutMs, '$.requestTimeoutMs', ctx, { integer: true })
    if (requestTimeoutMs !== undefined) result.requestTimeoutMs = requestTimeoutMs
  }

  if (!hasOwn(input, 'topics')) {
    ctx.add('$.topics', 'missing_key', 'Expected a non-empty topics object')
  } else if (!isPlainObject(input.topics)) {
    ctx.add('$.topics', 'invalid_type', 'Expected a non-empty topics object')
  } else if (Object.keys(input.topics).length === 0) {
    ctx.add('$.topics', 'empty_topics', 'Expected at least one topic')
  } else {
    const topics: Record<string, TopicSpec> = {}
    for (const key of Object.keys(input.topics)) {
      const topic = validateTopic(input.topics[key], joinPath('$.topics', key), ctx)
      if (topic !== undefined) setOwn(topics, key, topic)
    }
    result.topics = topics
  }

  if (ctx.issues.length > 0) {
    throw new TopicSocketSpecError('Invalid topic socket spec', ctx.issues)
  }
  return result
}
