# typed-topic-socket

[![CI](https://github.com/BlueHeartsWorkShop/typed-topic-socket/actions/workflows/ci.yml/badge.svg)](https://github.com/BlueHeartsWorkShop/typed-topic-socket/actions/workflows/ci.yml)
[![Docs](https://github.com/BlueHeartsWorkShop/typed-topic-socket/actions/workflows/docs.yml/badge.svg)](https://blueheartsworkshop.github.io/typed-topic-socket/)
[![npm version](https://img.shields.io/npm/v/typed-topic-socket.svg)](https://www.npmjs.com/package/typed-topic-socket)
[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](https://www.npmjs.com/package/typed-topic-socket?activeTab=dependencies)

**English** · [한국어](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/README.ko.md) · [Documentation](https://blueheartsworkshop.github.io/typed-topic-socket/)

A typed WebSocket client for multiplexing topics over one connection. The core has no runtime dependencies. React, Vue 3, and Svelte integrations are available through package subpaths.

## Install

```sh
pnpm add typed-topic-socket
```

The type declarations require TypeScript 5.4 or later. The client uses the global `WebSocket`; in a runtime without one (such as Node.js 20), pass `createWebSocket`.

## Quick start

```ts
import { createTopicSocket } from 'typed-topic-socket'

type Incoming = { price: { value: number } }
type Outgoing = { snapshot: { depth: number } }

const socket = createTopicSocket<Incoming, Outgoing>({
  url: 'wss://example.com/socket',
})

const unsubscribe = socket.subscribe('ticker:btc', {
  price: ({ value }) => console.log(value),
})

socket.connect()
const snapshot = await socket.request('ticker:btc', 'snapshot', { depth: 10 })

unsubscribe()
socket.disconnect()
```

`send(topic, event, payload)` sends an event without expecting a reply. `request(topic, event, payload, options?)` returns a promise with an `unknown` reply payload. Validate it before use. Requests start their timeout when called and default to 10 seconds. Both `subscribe` and `request` accept an `AbortSignal` through their options.

## Behavior

The first subscriber joins its topic and the last one leaves it. At each open, active topics are joined before the outbound FIFO queue is flushed. The queue holds up to 100 frames by default and drops the oldest on overflow. A dropped request rejects with `DISCONNECTED`. Requests already sent when a connection closes also reject with `DISCONNECTED`. Unsent requests can survive automatic reconnect, subject to their timeouts and cancellation.

Explicit `disconnect()` clears the queue and rejects every pending request. While the status is `closed`, `send` throws and `request` rejects with `DISCONNECTED`. Calling `connect()` again rejoins any topics that still have subscribers.

Use `getStatus()` for the current status and `onStatusChange(listener)` for future changes. `getActiveTopics()`, `getSubscriberCount(topic)`, and `getQueueSize()` expose the current subscription and queue counts.

## Options

| Option | Default |
| --- | --- |
| `url` | Required |
| `maxQueueSize` | `100` |
| `requestTimeoutMs` | `10000` |
| `reconnect` | Full jitter with a 500 ms initial ceiling and a 30 s cap. An `online` event can bypass the current delay. |
| `heartbeat` | Ping every 25 s with a 10 s pong timeout. |
| `protocol` | `defaultJsonProtocolAdapter` |
| `createWebSocket` | The global `WebSocket` constructor |
| `onProtocolError` | None |
| `onError` | None |

Set `reconnect` or `heartbeat` to `false` to disable it. Supply `reconnect.initialDelayMs` and `reconnect.maxDelayMs`, or `heartbeat.intervalMs` and `heartbeat.timeoutMs`, to customize timings. Pass `reconnect.shouldReconnect(event)` to stop reconnecting on specific close events (for example, auth rejection codes). Reconnect attempts are unlimited by default; `reconnect.maxAttempts` caps consecutive failures, after which the status becomes `closed`, the queue is cleared, and pending requests reject with `DISCONNECTED`. The backoff count resets after the connection stays open past the stability window (`min(initialDelayMs, 1000)` ms) or receives a `pong`.

## YAML spec and codegen

Describe topics and payloads in a YAML file:

```yaml
version: 1
url: wss://example.com/socket
heartbeat: false
topics:
  ticker:btc:
    events:
      price:
        type: object
        properties:
          value: number
        required: [value]
    requests:
      snapshot:
        request: { type: object, properties: { depth: number }, required: [depth] }
        response: { type: array, items: number }
```

Validate or generate typed helpers with the zero-dependency CLI:

```sh
npx typed-topic-socket validate socket.yaml
npx typed-topic-socket generate socket.yaml -o socket-types.ts
```

```ts
import { createTopicSocketFromSpec, generateTopicSocketTypes, parseTopicSocketYaml } from 'typed-topic-socket/spec'
```

`parseTopicSocketYaml` parses a zero-dependency YAML subset, `validateTopicSocketSpec` checks parsed objects (rejecting unknown keys, negative or non-finite numbers, and prototype-pollution keys), and `createTopicSocketFromSpec(spec, overrides?)` builds a client using the spec URL or `overrides.url`. `generateTopicSocketTypes` emits `TopicName`, `TopicEventMap`, `TopicRequestMap`, and typed helpers. A Draft 2020-12 JSON Schema lives at `schema/topic-socket.schema.json`.

## JSON frames

| `type` | Other fields |
| --- | --- |
| `join`, `leave` | `topic` |
| `event` | `topic`, `event`, `payload`, optional request `ref` |
| `ping`, `pong` | None |
| `reply` | Request `ref`, boolean `ok`, optional `payload` on success or `error` on failure |

The server should echo the request's string `ref` in its reply and respond to `ping` with `pong`. Supply a `ProtocolAdapter` to use different encoding or decoding. A malformed incoming frame is reported to `onProtocolError` when provided. Request failures use `TopicSocketError` with `TIMEOUT`, `ABORTED`, `DISCONNECTED`, `REPLY_ERROR`, or `PROTOCOL_ERROR`.

## UI adapters

- **React** (`typed-topic-socket/react`) provides `useTopicSocket(options)`, `useSocketStatus(socket)`, and `useTopic(socket, topic, handlers, { enabled })`. StrictMode-safe; recreates the socket when `url` changes and always invokes the latest handlers for the current topic.
- **Vue 3** (`typed-topic-socket/vue`) provides the same three composables. SSR-safe (`onMounted` connect); call them in an active effect scope. `useSocketStatus` returns a readonly ref, and the topic and `enabled` accept values, refs, or getters.
- **Svelte 4 and 5** (`typed-topic-socket/svelte`) provides `createStatusStore(socket)` and `createTopicStore(socket, topic, event, initialValue, reducer?)`. The topic store subscribes while it has readers and isolates subscriber exceptions.

For React and Vue, pass a nullish topic or `enabled: false` to skip the subscription.

## Documentation

- [Guide](https://blueheartsworkshop.github.io/typed-topic-socket/guide)
- [Frameworks](https://blueheartsworkshop.github.io/typed-topic-socket/frameworks)
- [Protocol](https://blueheartsworkshop.github.io/typed-topic-socket/protocol)
- [Comparison](https://blueheartsworkshop.github.io/typed-topic-socket/comparison)
- [Troubleshooting](https://blueheartsworkshop.github.io/typed-topic-socket/troubleshooting)
- [API reference](https://blueheartsworkshop.github.io/typed-topic-socket/api)
- [Releasing](https://blueheartsworkshop.github.io/typed-topic-socket/releasing)

[Changelog](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/CHANGELOG.md) · [Contributing](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/CONTRIBUTING.md) · [Security](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/SECURITY.md) · [MIT License](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/LICENSE)

## Engineering Note

Read the full architecture deep dive and design trade-offs on the engineering blog:

- [Ref-Counted Topic Multiplexing & React StrictMode WebSocket Lifecycle](https://blueheartsworkshop.github.io/notes/typed-topic-socket-refcount.html)
