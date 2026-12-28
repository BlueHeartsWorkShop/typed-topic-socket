# Troubleshooting

[한국어](./troubleshooting.ko.md)

## Node.js 20: `WebSocket is not defined` or uncaught `error` events

Node.js 20 does not expose a global `WebSocket` by default. Inject a `SocketTransport` factory (for example using the `ws` package) and pass `onError` to observe connection failures:

```ts
import WebSocket from 'ws'
import { createTopicSocket } from 'typed-topic-socket'

const socket = createTopicSocket({
  url: 'wss://example.com/socket',
  createWebSocket: (url) => new WebSocket(url) as unknown as WebSocket,
  onError: (error) => console.error('socket error:', error),
})
```

`typed-topic-socket` keeps a persistent `error` listener attached to every created transport so Node `EventEmitter`-based transports do not terminate the process on connection refusal or early close.

## Auth rejection loops (close codes `1008` / `4001`)

If your server accepts the handshake and immediately closes with an authorization code, stop automatic retries with `reconnect.shouldReconnect`:

```ts
const socket = createTopicSocket({
  url: 'wss://example.com/socket',
  reconnect: {
    shouldReconnect: (event) => event.code !== 1008 && event.code !== 4001,
  },
})
```

Backoff resets only after the connection stays open for a short stability window (or receives a `pong`), so short-lived failures still back off even when `shouldReconnect` returns `true`.

## React StrictMode or URL/token changes

In React 18/19 StrictMode, `useTopicSocket` defers `disconnect()` in a microtask guarded by a mount counter. Synchronous StrictMode remounts reuse the open socket instead of failing child mount `send()`/`request()` calls with `DISCONNECTED`.

When `options.url` changes (for example after switching accounts or refreshing a signed URL), `useTopicSocket` disconnects the previous socket and creates a new one for the new URL.

## Vue 3 SSR and effect scopes

`useTopicSocket` connects inside `onMounted` when called inside a component so server-side renders never open live sockets. `useSocketStatus` skips subscribing when `window` is undefined.

If you call `useTopicSocket` outside both a component and an `effectScope()`, there is no automatic disposal hook — call `socket.disconnect()` manually when finished.

## Outbound queue errors (`DISCONNECTED`)

`send()` and `request()` encode frames immediately when called.

- Non-serializable payloads (such as `BigInt` or circular references with the default JSON adapter) throw `TopicSocketError` (`PROTOCOL_ERROR`) immediately instead of failing silently later on flush.
- If `maxQueueSize` is `0`, calling `send()` or `request()` while disconnected throws `TopicSocketError` (`DISCONNECTED`).
- When the queue reaches `maxQueueSize`, the oldest queued entry is evicted; if it was a `request()`, its promise rejects with `DISCONNECTED`.

## Heartbeat timeouts on silent network drops

If the server stops responding to `ping` frames, `typed-topic-socket` closes the transport with code `4000` and immediately transitions into the reconnect flow without waiting for a stalled closing handshake. Ensure your server replies to `{ "type": "ping" }` with `{ "type": "pong" }`, or disable heartbeat with `heartbeat: false` if your server does not implement application-level pings.

## Debugging custom `ProtocolAdapter` implementations

Provide `onProtocolError` to inspect frames that fail `decode()` or return a non-object value:

```ts
const socket = createTopicSocket({
  url: 'wss://example.com/socket',
  protocol: myAdapter,
  onProtocolError: (error, raw) => {
    console.warn('protocol error:', error.code, error.message, raw)
  },
})
```
