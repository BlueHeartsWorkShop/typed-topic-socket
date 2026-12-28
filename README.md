# typed-topic-socket

A typed WebSocket client for multiplexing topics over one connection. The core has no runtime dependencies. React, Vue 3, and Svelte integrations are available through package subpaths.

```sh
pnpm add typed-topic-socket
```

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

The first subscriber joins its topic and the last one leaves it. At each open, active topics are joined before the outbound FIFO queue is flushed. The queue holds up to 100 frames by default and drops the oldest on overflow. A dropped request rejects with `DISCONNECTED`. Requests already sent when a connection closes also reject with `DISCONNECTED`. Unsent requests can survive automatic reconnect, subject to their timeouts and cancellation. Explicit `disconnect()` clears the queue and rejects every pending request. Calling `connect()` again rejoins any topics that still have subscribers.

Use `getStatus()` for the current status and `onStatusChange(listener)` for future changes. `getActiveTopics()`, `getSubscriberCount(topic)`, and `getQueueSize()` expose the current subscription and queue counts.

| Option | Default |
| --- | --- |
| `maxQueueSize` | `100` |
| `requestTimeoutMs` | `10000` |
| `reconnect` | Full jitter with a 500 ms initial ceiling and a 30 s cap. An `online` event can bypass the current delay. |
| `heartbeat` | Ping every 25 s with a 10 s pong timeout. |
| `protocol` | `defaultJsonProtocolAdapter` |
| `createWebSocket` | The global `WebSocket` constructor |

Set `reconnect` or `heartbeat` to `false` to disable it. Supply `reconnect.initialDelayMs` and `reconnect.maxDelayMs`, or `heartbeat.intervalMs` and `heartbeat.timeoutMs`, to customize timings. Reconnect attempts are unlimited by default; `reconnect.maxAttempts` caps consecutive failures, after which the status becomes `closed`, the queue is cleared, and pending requests reject with `DISCONNECTED`. A successful open resets the count.

## JSON frames

| `type` | Other fields |
| --- | --- |
| `join`, `leave` | `topic` |
| `event` | `topic`, `event`, `payload`, optional request `ref` |
| `ping`, `pong` | None |
| `reply` | Request `ref`, boolean `ok`, optional `payload` on success or `error` on failure |

The server should echo the request's string `ref` in its reply and respond to `ping` with `pong`. Supply a `ProtocolAdapter` to use different encoding or decoding. A malformed incoming frame is reported to `onProtocolError` when provided. Request failures use `TopicSocketError` with `TIMEOUT`, `ABORTED`, `DISCONNECTED`, `REPLY_ERROR`, or `PROTOCOL_ERROR`.

## UI adapters

- **React** (`typed-topic-socket/react`) provides `useTopicSocket(options)`, `useSocketStatus(socket)`, and `useTopic(socket, topic, handlers, { enabled })`. The socket uses the initial options for the lifetime of the component. The topic subscription uses the latest handlers.
- **Vue 3** (`typed-topic-socket/vue`) provides the same three composables. Call them in an active effect scope. `useSocketStatus` returns a readonly ref. The topic and `enabled` can be values, refs, or getters.
- **Svelte 4 and 5** (`typed-topic-socket/svelte`) provides `createStatusStore(socket)` and `createTopicStore(socket, topic, event, initialValue, reducer?)`. The topic store subscribes while it has readers. Without a reducer, incoming payloads replace the current value.

For React and Vue, pass a nullish topic or `enabled: false` to skip the subscription.

[한국어](./README.ko.md) · [MIT License](./LICENSE)
