import { describe, expect, it } from 'vitest'
import { createTopicSocketFromSpec, generateTopicSocketTypes, parseTopicSocketYaml, TopicSocketSpecError, validateTopicSocketSpec } from '../src/spec'
import type { TopicSocketSpec } from '../src/spec'
import { createMockFactory } from './mock-websocket'

const yamlSpec = `# Declarative socket spec
version: 1
url: "wss://example.com/socket" # endpoint
reconnect:
  initialDelayMs: 100
  maxDelayMs: 1000
  maxAttempts: 3
heartbeat: false
maxQueueSize: 50
requestTimeoutMs: 5000
topics:
  ticker:btc:
    description: BTC market data
    events:
      price:
        type: object
        properties:
          value: number
          change: number?
        required: [value]
      status: { type: enum, values: [open, closed, 1, true] }
    requests:
      snapshot:
        request:
          type: object
          properties:
            depth: number
          required:
            - depth
        response:
          type: array
          items: number
  chat:
    events:
      message: string
      tags:
        type: array
        items: 'string?'
`

describe('parseTopicSocketYaml', () => {
  it('parses nested topics, comments, lists, inline collections, and scalars', () => {
    const spec = parseTopicSocketYaml(yamlSpec)

    expect(spec.version).toBe(1)
    expect(spec.url).toBe('wss://example.com/socket')
    expect(spec.reconnect).toEqual({ initialDelayMs: 100, maxDelayMs: 1000, maxAttempts: 3 })
    expect(spec.heartbeat).toBe(false)
    expect(spec.maxQueueSize).toBe(50)
    expect(spec.requestTimeoutMs).toBe(5000)
    expect(spec.topics['ticker:btc']?.description).toBe('BTC market data')
    expect(spec.topics['ticker:btc']?.events?.price).toEqual({
      type: 'object',
      properties: { value: 'number', change: 'number?' },
      required: ['value'],
    })
    expect(spec.topics['ticker:btc']?.events?.status).toEqual({
      type: 'enum',
      values: ['open', 'closed', 1, true],
    })
    expect(spec.topics['ticker:btc']?.requests?.snapshot).toEqual({
      request: {
        type: 'object',
        properties: { depth: 'number' },
        required: ['depth'],
      },
      response: {
        type: 'array',
        items: 'number',
      },
    })
    expect(spec.topics.chat?.events?.message).toBe('string')
    expect(spec.topics.chat?.events?.tags).toEqual({ type: 'array', items: 'string?' })
  })

  it('parses inline root objects and quoted strings', () => {
    const spec = parseTopicSocketYaml(
      '{ version: 1, topics: { chat: { description: "hello # not comment", events: { message: "string" } } } }',
    )
    expect(spec.topics.chat?.description).toBe('hello # not comment')
    expect(spec.topics.chat?.events?.message).toBe('string')
    expect(parseTopicSocketYaml('topics: { chat: { description: \'it\'\'s fine\' } }').topics.chat?.description).toBe("it's fine")
  })

  it('rejects prototype pollution keys', () => {
    expect(() => parseTopicSocketYaml('__proto__: { polluted: true }\ntopics: {}')).toThrow(TopicSocketSpecError)
    expect(() => parseTopicSocketYaml('topics:\n  chat:\n    constructor: string')).toThrow(TopicSocketSpecError)
    expect(() => parseTopicSocketYaml('topics: { chat: { events: { prototype: string } } }')).toThrow(TopicSocketSpecError)
  })

  it('rejects malformed YAML', () => {
    expect(() => parseTopicSocketYaml('')).toThrow(TopicSocketSpecError)
    expect(() => parseTopicSocketYaml('topics:\n  chat:\n   bad')).toThrow(TopicSocketSpecError)
  })
})

describe('validateTopicSocketSpec', () => {
  const base = { topics: { chat: { events: { message: 'string' } } } }

  function expectIssues(input: unknown, code?: string): void {
    try {
      validateTopicSocketSpec(input)
      throw new Error('Expected validation to fail')
    } catch (error) {
      expect(error).toBeInstanceOf(TopicSocketSpecError)
      const specError = error as TopicSocketSpecError
      expect(specError.issues.length).toBeGreaterThan(0)
      if (code) expect(specError.issues.some((issue) => issue.code === code)).toBe(true)
    }
  }

  it('accepts a minimal spec and normalizes it', () => {
    const spec = validateTopicSocketSpec(base)
    expect(spec.topics.chat?.events?.message).toBe('string')
  })

  it('rejects non-object inputs and empty topics', () => {
    expectIssues(null, 'invalid_type')
    expectIssues([], 'invalid_type')
    expectIssues('not a spec', 'invalid_type')
    expectIssues({ topics: {} }, 'empty_topics')
    expectIssues({ topics: [] }, 'invalid_type')
    expectIssues({}, 'missing_key')
  })

  it('rejects unknown keys at the top level and inside topics', () => {
    expectIssues({ ...base, unknown: true }, 'unknown_key')
    expectIssues({ topics: { chat: { unknown: true } } }, 'unknown_key')
    expectIssues({ topics: { chat: {} }, reconnect: { nope: 1 } }, 'unknown_key')
    expectIssues(
      { topics: { chat: { events: { message: { type: 'object', nope: true } } } } },
      'unknown_key',
    )
  })

  it('rejects negative numbers and non-finite numbers', () => {
    expectIssues({ ...base, maxQueueSize: -1 }, 'negative_number')
    expectIssues({ ...base, requestTimeoutMs: -10 }, 'negative_number')
    expectIssues({ ...base, reconnect: { initialDelayMs: -1 } }, 'negative_number')
    expectIssues({ ...base, reconnect: { maxAttempts: -1 } }, 'negative_number')
    expectIssues({ ...base, heartbeat: { intervalMs: -5 } }, 'negative_number')
    expectIssues({ ...base, maxQueueSize: Number.NaN }, 'invalid_number')
    expectIssues({ ...base, requestTimeoutMs: Number.POSITIVE_INFINITY }, 'invalid_number')
    expectIssues({ ...base, reconnect: { maxDelayMs: Number.NaN } }, 'invalid_number')
  })

  it('rejects invalid field types and versions', () => {
    expectIssues({ ...base, version: 2 }, 'invalid_version')
    expectIssues({ topics: { chat: { events: { message: 'object' } } } }, 'invalid_type')
    expectIssues({ topics: { chat: { events: { message: { type: 'enum', values: [null] } } } } }, 'invalid_type')
    expectIssues({ topics: { chat: { events: { message: { type: 'array', items: 'date' } } } } }, 'invalid_type')
  })

  it('rejects prototype pollution keys anywhere in object trees', () => {
    const topLevel = JSON.parse('{"topics":{"chat":{}},"__proto__":{"polluted":true}}')
    expectIssues(topLevel, 'prototype_pollution')
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()

    const nested = JSON.parse('{"topics":{"chat":{"events":{"constructor":"string"}}}}')
    expectIssues(nested, 'prototype_pollution')

    const deep = JSON.parse('{"topics":{"chat":{"events":{"message":{"type":"object","properties":{"prototype":"string"}}}}}}')
    expectIssues(deep, 'prototype_pollution')

    const inArray = JSON.parse('{"topics":{"chat":{}},"extra":[]}')
    inArray.extra = JSON.parse('[{"__proto__":{}}]')
    expectIssues(inArray, 'prototype_pollution')
  })
})

describe('createTopicSocketFromSpec', () => {
  it('creates a socket using the spec url and runtime bindings', () => {
    const factory = createMockFactory()
    const spec: TopicSocketSpec = {
      version: 1,
      url: 'ws://spec.invalid',
      reconnect: false,
      heartbeat: false,
      topics: { chat: { events: { message: 'string' } } },
    }
    const socket = createTopicSocketFromSpec(spec, {
      url: 'ws://override.invalid',
      createWebSocket: factory.createWebSocket,
    })
    socket.connect()
    expect(factory.last.url).toBe('ws://override.invalid')
    factory.last.open()
    expect(socket.getStatus()).toBe('open')
    socket.disconnect()
  })

  it('requires a url from the spec or overrides', () => {
    expect(() => createTopicSocketFromSpec({ topics: { chat: {} } })).toThrow(TopicSocketSpecError)
    try {
      createTopicSocketFromSpec({ topics: { chat: {} } })
    } catch (error) {
      expect((error as TopicSocketSpecError).issues[0]?.code).toBe('missing_url')
    }
  })

  it('validates the spec before creating a socket', () => {
    expect(() => createTopicSocketFromSpec({ topics: {} })).toThrow(TopicSocketSpecError)
    expect(() => createTopicSocketFromSpec(null)).toThrow(TopicSocketSpecError)
  })
})

describe('generateTopicSocketTypes', () => {
  it('generates typed topic maps and helper signatures', () => {
    const spec = parseTopicSocketYaml(yamlSpec)
    const code = generateTopicSocketTypes(spec)

    expect(code).toContain('export type TopicName = "ticker:btc" | "chat"')
    expect(code).toContain('export interface TopicEventMap')
    expect(code).toContain('export interface TopicRequestMap')
    expect(code).toContain("from 'typed-topic-socket'")
    expect(code).toContain('createTopicSocket')
    expect(code).toContain('subscribeTopic')
    expect(code).toContain('sendTopic')
    expect(code).toContain('requestTopic')
    expect(code).toContain(
      'TopicRequestMap[Topic][Request] extends { request: infer Payload } ? Payload : never',
    )
    expect(code).toContain(
      'TopicRequestMap[Topic][Request] extends { response: infer Payload } ? Payload : never',
    )
    expect(code).toContain('payload: TopicRequestPayload<Topic, Request>')
    expect(code).toContain('Promise<TopicResponsePayload<Topic, Request>>')
    expect(code).toContain('value: number')
    expect(code).toContain('change?: number | undefined')
    expect(code).toContain('status: "open" | "closed" | 1 | true')
    expect(code).toContain('response: Array<number>')
  })

  it('rejects invalid specs', () => {
    expect(() => generateTopicSocketTypes({ topics: {} })).toThrow(TopicSocketSpecError)
  })
})

describe('parseTopicSocketYaml regressions', () => {
  const issueCode = (yaml: string): string | undefined => {
    try {
      parseTopicSocketYaml(yaml)
    } catch (error) {
      return (error as TopicSocketSpecError).issues[0]?.code
    }
    return undefined
  }

  it('treats quotes inside plain scalars and keys as text', () => {
    const spec = parseTopicSocketYaml(`topics:\n  bob's:\n    description: Bob's 5" room # note`)
    expect(spec.topics["bob's"]?.description).toBe(`Bob's 5" room`)
    const flow = parseTopicSocketYaml("topics: { chat: { description: Bob's room, events: {} } } # note")
    expect(flow.topics.chat).toEqual({ description: "Bob's room", events: {} })
  })

  it('keeps # inside quoted values in sequences and collections', () => {
    const spec = parseTopicSocketYaml(
      "topics:\n  a:\n    events:\n      s:\n        type: enum\n        values:\n          - 'x # y'",
    )
    expect(spec.topics.a?.events?.s).toEqual({ type: 'enum', values: ['x # y'] })
  })

  it('allows unquoted names with colons in flow collections', () => {
    const spec = parseTopicSocketYaml('topics: { ticker:btc: { events: { price:last: number } } }')
    expect(spec.topics['ticker:btc']?.events).toEqual({ 'price:last': 'number' })
    const json = parseTopicSocketYaml('{"topics":{"a:b":{"events":{"m":"string"}}}}')
    expect(json.topics['a:b']?.events).toEqual({ m: 'string' })
  })

  it('accepts a list at the same indentation as its key', () => {
    const spec = parseTopicSocketYaml(
      'topics:\n  a:\n    events:\n      m:\n        type: object\n        required:\n        - id\n        properties:\n          id: string',
    )
    expect(spec.topics.a?.events?.m).toEqual({ type: 'object', required: ['id'], properties: { id: 'string' } })
  })

  it('rejects unsupported YAML instead of misreading it', () => {
    expect(issueCode('topics:\n  a: {}\n---\nurl: wss://example.com')).toBe('unsupported_syntax')
    expect(issueCode('topics:\n  a:\n    description: >-')).toBe('unsupported_syntax')
    expect(issueCode('topics:\n  a:\n    description: |\n      text')).toBe('unsupported_syntax')
    expect(issueCode('topics:\n  a:\n    description: *alias')).toBe('unsupported_syntax')
    expect(issueCode('topics:\n  a: &anchor {}')).toBe('unsupported_syntax')
    expect(issueCode('---\ntopics:\n  a: {}\n...\n')).toBeUndefined()
    expect(issueCode('topics:\n  a:\n    description: !important')).toBe('unsupported_syntax')
    for (const key of ['&k a', '*k', '!!str a']) {
      expect(issueCode(`topics:\n  ${key}: {}\n`)).toBe('unsupported_syntax')
      expect(issueCode(`topics: {${key}: {}}`)).toBe('unsupported_syntax')
    }
    expect(issueCode('topics:\n  a:\n    events:\n      m:\n        type: enum\n        values:\n        - - a\n')).toBe('unsupported_syntax')
  })

  it('rejects content after an empty first document', () => {
    expect(issueCode('---\n---\ntopics:\n  a: {}\n')).toBe('unsupported_syntax')
  })

  it.each(['---\n...\n', '\uFEFF---\n---\n', '...\n', '...\n---\n', '---\n# note\n---\n'])('rejects content after %j', (head) => {
    expect(issueCode(`${head}topics:\n  a: {}\n`)).toBe('unsupported_syntax')
  })

  it('reads a document after a byte order mark', () => {
    expect(issueCode('\uFEFF---\ntopics:\n  a: {}\n')).toBeUndefined()
  })

  it('rejects an indented document marker', () => {
    expect(issueCode('topics:\n  a: {}\n  ---\n  b: {}\n')).toBe('invalid_syntax')
  })

  it.each([
    ['"x # y"', 'x # y'],
    ["'x # y'", 'x # y'],
    ["Hello, 'twas nice # c", "Hello, 'twas nice"],
    ["see [ 'x # c", "see [ 'x"],
    ['say "hi # there"', 'say "hi'],
  ])('reads the description %s', (raw, expected) => {
    const spec = parseTopicSocketYaml(`topics:\n  a:\n    description: ${raw}\n`)
    expect(spec.topics.a?.description).toBe(expected)
  })

  it('keeps quoted hashes in sequence items, flow collections, and after quoted keys', () => {
    const spec = parseTopicSocketYaml(
      'topics:\n  "a: b": {description: \'x # y\'} # c\n  d:\n    events:\n      m:\n        type: enum\n        values:\n        - \'p # q\'\n      n: {type: enum, values: [\'r # s\', "t, # u"]}\n',
    )
    expect(spec.topics['a: b']?.description).toBe('x # y')
    expect(spec.topics.d?.events?.m).toMatchObject({ values: ['p # q'] })
    expect(spec.topics.d?.events?.n).toMatchObject({ values: ['r # s', 't, # u'] })
  })
})
