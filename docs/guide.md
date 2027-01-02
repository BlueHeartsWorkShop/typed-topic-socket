# Guide

[한국어](./guide.ko.md)

## Getting started

```sh
pnpm add typed-topic-socket
```

Declare one event map for incoming events and one for outgoing events. Each key is an event name and each value is its payload type.

```ts
import { createTopicSocket } from 'typed-topic-socket'

type Incoming = {
  price: { value: number }
  notice: { message: string }
}
type Outgoing = {
  snapshot: { depth: number }
  seen: { id: string }
}

const socket = createTopicSocket<Incoming, Outgoing>({
  url: 'wss://example.com/socket',
})

const unsubscribe = socket.subscribe('ticker:btc', {
  price: ({ value }) => console.log(value),
})

socket.connect()
```

The event maps are compile-time types only. Incoming payloads are not validated at runtime.

The client uses the global `WebSocket`. In a runtime without one, pass [`createWebSocket`](./api.md).

## State machine

| From | Trigger | To |
| --- | --- | --- |
| `idle` | `connect()` | `connecting` |
| `connecting`, `reconnecting` | socket opens | `open` |
| `connecting`, `open` | socket closes | `reconnecting` |
| `reconnecting` | delay elapses or `online` | stays `reconnecting` while the next attempt runs |
| `connecting`, `open`, `reconnecting` | socket closes with reconnect disabled or exhausted | `closed` |
| any | `disconnect()` | `closed` |
| `closed` | `connect()` | `connecting` |

`connect()` does nothing while the status is `connecting`, `open`, or `reconnecting`.

```ts
const stop = socket.onStatusChange((status) => console.log(status))
console.log(socket.getStatus())
stop()
```

`onStatusChange` reports future changes only; it does not call the listener with the current status.

## Ref-counted subscriptions

Any number of subscribers can share a topic. Only the first sends `join`, and only removing the last sends `leave`.

```ts
const offA = socket.subscribe('metrics:cpu', {})   // sends join when open
const offB = socket.subscribe('metrics:cpu', {})   // no frame
socket.getSubscriberCount('metrics:cpu')           // 2
offA()                                             // no frame
offB()                                             // sends leave when open
```

The unsubscribe function is safe to call more than once. You can also pass an `AbortSignal`:

```ts
const controller = new AbortController()
socket.subscribe('notifications', {
  notice: ({ message }) => console.log(message),
}, { signal: controller.signal })

controller.abort()
```

Subscribing before the connection opens is fine. Every active topic is joined on each open, including after a reconnect.

## Reconnect, backoff, and jitter

After an unexpected close, the delay before attempt `n` (starting at 0) is a random value from 0 up to, but not including, `min(maxDelayMs, initialDelayMs × 2ⁿ)`.

```ts
createTopicSocket({
  url: 'wss://example.com/socket',
  reconnect: { initialDelayMs: 500, maxDelayMs: 30_000, maxAttempts: 10 },
})
```

- Attempts are unlimited unless `maxAttempts` is set. The retry count resets only after the connection stays open for `min(initialDelayMs, 1000)` ms, or when a `pong` is received. Calling `connect()` again after the client is closed also starts the count at zero.
- When attempts run out, the status becomes `closed`, the queue is cleared, and pending requests reject with `DISCONNECTED`.
- `reconnect: false` disables reconnecting.

### Online recovery

While a retry is waiting, a global `online` event skips the remaining delay and connects immediately. This applies where `globalThis` supports events, such as browsers.

## Outbound FIFO queue

`send` and `request` calls made while the socket is not open are queued and flushed in order after topics are joined.

```ts
socket.send('doc:1', 'seen', { id: 'a1' })
socket.getQueueSize()
```

- `maxQueueSize` defaults to 100. When full, the oldest frame is dropped. A dropped `send` is silent; a dropped `request` rejects with `DISCONNECTED`.
- `maxQueueSize: 0` disables queueing: `send` throws and `request` rejects while not open.
- `disconnect()` clears the queue.
- While `closed`, `send` throws and `request` rejects. Call `connect()` first.

## Heartbeat

While open, the client sends `ping` every `intervalMs` (25 s). If no `pong` arrives within `timeoutMs` (10 s), it closes the transport with code `4000`, and the normal reconnect flow follows. It also answers a server `ping` with `pong`.

```ts
createTopicSocket({
  url: 'wss://example.com/socket',
  heartbeat: { intervalMs: 15_000, timeoutMs: 5_000 },
})
```

Set `heartbeat: false` if your server does not reply to `ping`.

## Request and acknowledgement

`request` sends an event with a `ref` and resolves when the server sends a matching `reply`.

```ts
import { TopicSocketError } from 'typed-topic-socket'

const controller = new AbortController()

try {
  const reply = await socket.request(
    'ticker:btc',
    'snapshot',
    { depth: 10 },
    { timeoutMs: 3_000, signal: controller.signal },
  )
  console.log(reply) // unknown: validate before use
} catch (error) {
  if (error instanceof TopicSocketError) console.error(error.code)
}
```

The timeout starts when `request` is called, so time spent in the queue counts. A request that was already sent rejects if the connection closes; it is not sent again. A queued request survives automatic reconnect until it times out or is aborted.

A request does not subscribe to its topic. See [Protocol](./protocol.md) for the server's side.

### CLI

The package includes a CLI for common spec-related tasks, accessible via `typed-topic-socket`:

- `typed-topic-socket validate <spec-file>` — Validates a YAML spec file and exits with code 0 if valid, or exits with code 1 and prints validation errors if invalid.
- `typed-topic-socket generate <spec-file>` — Reads a YAML spec file and prints generated TypeScript types to stdout, which can be redirected to a `.ts` file.

Usage:

```bash
# Validate a spec
typed-topic-socket validate spec.yaml

# Generate types from a spec
typed-topic-socket generate spec.yaml > types.ts
```

### JSON Schema

The JSON Schema at [`schema/topic-socket.schema.json`](https://blueheartsworkshop.github.io/typed-topic-socket/topic-socket.schema.json) provides first-class schema validation for topic socket specs, drafted against [JSON Schema Draft 2020-12](https://json-schema.org/specification/json-schema-validation/2020-12/). It can be used with [Ajv](https://ajv.js.org/), [jsome](https://github.com/brimdata/jsome), or any JSON Schema validator to validate spec objects.

### Codegen Usage

Run `generateTopicSocketTypes` with a validated `TopicSocketSpec` to generate TypeScript types for event maps, request maps, and payload types. The generated types include `TopicName`, `TopicEventMap`, `TopicRequestMap`, `TopicEventPayload`, `TopicResponsePayload`, and helper functions (`subscribeTopic`, `sendTopic`, `requestTopic`). This is especially useful when using the YAML declarative spec workflow — parse the YAML, validate it, then generate types to use with typed framework adapters.

Example:

```ts
import { readFileSync } from 'node:fs'
import { parseTopicSocketYaml, validateTopicSocketSpec, generateTopicSocketTypes } from 'typed-topic-socket/spec'

const yaml = readFileSync('spec.yaml', 'utf8')
const spec = validateTopicSocketSpec(parseTopicSocketYaml(yaml))
const types = generateTopicSocketTypes(spec)
```
