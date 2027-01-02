# API reference

[한국어](./api.ko.md)

## `typed-topic-socket`

Value exports: `createTopicSocket`, `defaultJsonProtocolAdapter`, `TopicSocketError`.

### `createTopicSocket`

```ts
function createTopicSocket<
  TIncoming extends object = Record<string, unknown>,
  TOutgoing extends object = Record<string, unknown>,
>(options: TopicSocketOptions): TopicSocket<TIncoming, TOutgoing>
```

Creates a client in the `idle` state. It does not connect until `connect()` is called. Throws `RangeError` if a numeric option is not a non-negative safe integer, if a timeout or delay exceeds `2147483647`, or if a reconnect delay, heartbeat interval, or heartbeat timeout is less than `1`.

### `TopicSocketOptions`

```ts
interface TopicSocketOptions {
  url: string | URL
  createWebSocket?: (url: string | URL) => SocketTransport
  protocol?: ProtocolAdapter
  reconnect?: false | ReconnectOptions
  heartbeat?: false | { intervalMs?: number; timeoutMs?: number }
  maxQueueSize?: number
  requestTimeoutMs?: number
  onProtocolError?: (error: TopicSocketError) => void
  onError?: (error: unknown) => void
}

interface ReconnectOptions {
  initialDelayMs?: number
  maxDelayMs?: number
  maxAttempts?: number
  shouldReconnect?: (event: CloseEventLike) => boolean
}

interface CloseEventLike {
  code: number
  reason: string
  wasClean?: boolean
}
```

| Option | Default | Notes |
| --- | --- | --- |
| `url` | Required | Passed to `createWebSocket` on every attempt |
| `createWebSocket` | `(url) => new WebSocket(url)` | If it throws, a reconnect is scheduled |
| `protocol` | `defaultJsonProtocolAdapter` | |
| `reconnect.initialDelayMs` | `500` | |
| `reconnect.maxDelayMs` | `30000` | |
| `reconnect.maxAttempts` | Unlimited | Consecutive failures, including connections that close before becoming stable |
| `reconnect.shouldReconnect` | Always `true` | Return `false` to end in `closed`, for example on `1008` or `4001`. Not called when the client drops the connection itself |
| `heartbeat.intervalMs` | `25000` | |
| `heartbeat.timeoutMs` | `10000` | |
| `maxQueueSize` | `100` | `0` disables queueing |
| `requestTimeoutMs` | `10000` | |
| `onProtocolError` | None | Protocol errors with no caller to receive them |
| `onError` | None | `createWebSocket` exceptions, transport `error` events, and send failures. Exceptions it throws are ignored |

The backoff resets once a connection stays open for `min(initialDelayMs, 1000)` ms or receives a pong. Outbound frames are encoded when `send` or `request` is called, so serialization errors surface immediately. Frames that fail to send while the queue is flushed stay queued for the next connection.

### `TopicSocket<TIncoming, TOutgoing>`

| Method | Description |
| --- | --- |
| `connect(): void` | Starts connecting from `idle` or `closed`; otherwise does nothing |
| `disconnect(): void` | Closes, clears the queue, and rejects pending requests. Subscriptions remain |
| `getStatus(): SocketStatus` | Current status |
| `onStatusChange(listener): () => void` | Observes future changes; returns an unsubscribe function |
| `getActiveTopics(): string[]` | Topics with at least one subscriber |
| `getSubscriberCount(topic): number` | Subscribers for a topic |
| `getQueueSize(): number` | Frames waiting to be sent |
| `subscribe(topic, handlers, options?): () => void` | Adds a subscriber. An already aborted signal adds nothing |
| `send(topic, event, payload): void` | Sends or queues an event. Throws `TopicSocketError` if it cannot |
| `request(topic, event, payload, options?): Promise<unknown>` | Sends an event and waits for its reply |

`event` must be a key of `TOutgoing`, and `payload` its value type.

An exception thrown by an event handler or status listener is rethrown in a microtask, so other listeners still run.

### `SubscriptionOptions` and `RequestOptions`

```ts
interface SubscriptionOptions {
  signal?: AbortSignal
}

interface RequestOptions extends SubscriptionOptions {
  timeoutMs?: number
}
```

### `SocketStatus`

```ts
type SocketStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed'
```

### `TopicSocketError`

```ts
class TopicSocketError extends Error {
  constructor(code: TopicSocketErrorCode, message: string, options?: ErrorOptions)
  readonly code: TopicSocketErrorCode
}
```

| Code | Meaning |
| --- | --- |
| `TIMEOUT` | No reply within the timeout |
| `ABORTED` | The request's signal was aborted |
| `DISCONNECTED` | Closed, send failed, or dropped from the queue |
| `REPLY_ERROR` | The server replied with `ok: false`; `cause` holds `error` |
| `PROTOCOL_ERROR` | The protocol adapter failed |

### Protocol types

```ts
type TopicFrame =
  | { type: 'join' | 'leave'; topic: string }
  | { type: 'event'; topic: string; event: string; payload: unknown; ref?: string }
  | { type: 'ping' | 'pong' }
  | { type: 'reply'; ref: string; ok: true; payload?: unknown }
  | { type: 'reply'; ref: string; ok: false; error?: unknown }

interface ProtocolAdapter {
  encode(frame: TopicFrame): string | ArrayBufferLike | Blob | ArrayBufferView
  decode(data: unknown): TopicFrame
}
```

`defaultJsonProtocolAdapter` implements [the JSON protocol](./protocol.md).

### YAML Declarative Spec API

This package provides a YAML-first declarative specification for configuring a `TopicSocket`. The spec can be used to create a socket entirely from a YAML document without writing TypeScript options.

- `parseTopicSocketYaml(yaml: string): TopicSocketSpec` — Parses a YAML string into a validated `TopicSocketSpec` object. Zero-dependency subset parser with no external runtime dependencies.
- `validateTopicSocketSpec(input: unknown): TopicSocketSpec` — Strictly validates a spec object against the topic socket specification. Enforces top-level keys (`version`, `url`, `reconnect`, `heartbeat`, `maxQueueSize`, `requestTimeoutMs`, `topics`), unknown key rejection, type validation for numbers/strings/enums/objects/arrays, and structural constraints (e.g., `topics` must be a non-empty object).
- `createTopicSocketFromSpec(spec: TopicSocketSpec | unknown, overrides?: TopicSocketSpecBindings): TopicSocket` — Constructs a `TopicSocket` instance from a validated spec object. Provides the bridge between declarative specs and runtime connections.
- `generateTopicSocketTypes(spec: TopicSocketSpec): string` — Generates TypeScript types from a spec: `TopicName` union, `TopicEventMap`, `TopicRequestMap`, `TopicEventPayload`, `TopicResponsePayload`, and helper functions (`subscribeTopic`, `sendTopic`, `requestTopic`). Fixes `TS2536` conditional type errors for payload and response types.

### CLI

The package includes a CLI for common spec-related tasks:

- `typed-topic-socket validate <spec-file>` — Validates a YAML spec file and exits with code 0 if valid, or exits with code 1 and prints validation errors if invalid.
- `typed-topic-socket generate <spec-file>` — Reads a YAML spec file and prints generated TypeScript types to stdout, which can be redirected to a `.ts` file.

Usage:

```bash
# Validate a spec
typed-topic-socket validate spec.yaml

# Generate types from a spec
typed-topic-socket generate spec.yaml > types.ts
```

### JSON Schema Draft 2020-12

The JSON Schema at [`schema/topic-socket.schema.json`](https://blueheartsworkshop.github.io/typed-topic-socket/topic-socket.schema.json) provides first-class schema validation for topic socket specs. It is drafted against [Draft 2020-12](https://json-schema.org/specification/json-schema-validation/2020-12/) and covers all supported specification keys including `version`, `url`, `reconnect`, `heartbeat`, `maxQueueSize`, `requestTimeoutMs`, `topics` (with nested `description`, `events`, and `requests`), field types (`string`, `number`, `boolean`, `unknown`, `null` and their optional variants), object/enum/array field definitions, and forbidden keys (`__proto__`, `constructor`, `prototype`). Can be used with [Ajv](https://ajv.js.org/), [jsome](https://github.com/brimdata/jsome), or any JSON Schema validator.

### Codegen Usage

Run `generateTopicSocketTypes` with a validated `TopicSocketSpec` to generate TypeScript types for event maps, request maps, and payload types. The generated types include:

- `TopicName` — Union of all topic names
- `TopicEventMap` — Event map with payload types per topic/event
- `TopicRequestMap` — Request map with `request`/`response` field types per topic/request
- `TopicEventPayload<Topic, Event>` — Payload type for a given topic/event
- `TopicResponsePayload<Topic, Request>` — Response payload type for a given topic/request
- Helper functions: `createTypedTopicSocket`, `subscribeTopic`, `sendTopic`, `requestTopic`

Example:

```ts
import { readFileSync } from 'node:fs'
import { generateTopicSocketTypes, parseTopicSocketYaml, validateTopicSocketSpec } from 'typed-topic-socket/spec'

const yaml = readFileSync('spec.yaml', 'utf8')
const spec = validateTopicSocketSpec(parseTopicSocketYaml(yaml))
const types = generateTopicSocketTypes(spec)
```

### Other types

```ts
type EventName<Events extends object> = Extract<keyof Events, string>

type TopicHandlers<Events extends object> = {
  [Event in EventName<Events>]?: (payload: Events[Event]) => void
}

type SocketTransport = Pick<
  WebSocket,
  'readyState' | 'send' | 'close' | 'addEventListener' | 'removeEventListener'
>
```

## `typed-topic-socket/react`

```ts
function useTopicSocket<TIncoming, TOutgoing>(
  options: TopicSocketOptions,
): TopicSocket<TIncoming, TOutgoing>

function useSocketStatus(socket): SocketStatus

function useTopic(
  socket,
  topic: string | null | undefined,
  handlers: TopicHandlers<TIncoming>,
  options?: { enabled?: boolean },
): void
```

## `typed-topic-socket/vue`

```ts
function useTopicSocket<TIncoming, TOutgoing>(
  options: TopicSocketOptions,
): TopicSocket<TIncoming, TOutgoing>

function useSocketStatus(socket): Readonly<Ref<SocketStatus>>

function useTopic(
  socket,
  topic: MaybeRefOrGetter<string | null | undefined>,
  handlers: TopicHandlers<TIncoming>,
  options?: { enabled?: MaybeRefOrGetter<boolean> },
): void
```

## `typed-topic-socket/svelte`

```ts
interface Readable<Value> {
  subscribe(run: (value: Value) => void): () => void
}

function createStatusStore(socket): Readable<SocketStatus>

function createTopicStore(
  socket,
  topic: string,
  event: Event,
  initialValue: TIncoming[Event],
): Readable<TIncoming[Event]>

function createTopicStore<State>(
  socket,
  topic: string,
  event: Event,
  initialValue: State,
  reducer: (state: State, payload: TIncoming[Event]) => State,
): Readable<State>
```

The `Readable` type is exported from this subpath. Adapter signatures above omit some generic parameters and argument types for brevity. See [Frameworks](./frameworks.md) for behavior.
