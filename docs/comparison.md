# Comparison

[한국어](./comparison.ko.md)

`typed-topic-socket` sits between raw WebSocket wrappers and full-stack real-time frameworks. It keeps the wire layer neutral and dependency-free while handling the state machine, topic reference counting, and UI lifecycle integration that applications otherwise rebuild by hand.

## Feature matrix

| Capability | `typed-topic-socket` | Native `WebSocket` | `reconnecting-websocket` / `partysocket` | `socket.io-client` |
| --- | --- | --- | --- | --- |
| Runtime dependencies | **0** | 0 | 0 | Multiple (`engine.io-client`, parsers, etc.) |
| Server protocol requirement | Any WebSocket server (`ProtocolAdapter`) | Any WebSocket server | Any WebSocket server | Requires Socket.IO server |
| Typed incoming & outgoing events | Built-in generics | Manual | Manual | Built-in generics |
| Ref-counted topic multiplexing (`join`/`leave`) | Built-in | Manual | Manual | Server rooms only (client tracks manually) |
| Automatic topic re-join on reconnect | Built-in | Manual | Manual | Manual |
| Reconnect backoff + full jitter + `online` recovery | Built-in | Manual | Built-in | Built-in |
| Half-open detection (heartbeat ping/pong) | Built-in | Manual | Manual | Built-in |
| Request/reply promises + timeout + `AbortSignal` | Built-in | Manual | Manual | Ack callbacks / `timeout()` |
| Bounded offline FIFO queue | Built-in (`maxQueueSize`) | Manual | Buffering only | Built-in |
| React / Vue 3 / Svelte 4 & 5 adapters | Built-in subpaths (StrictMode & SSR safe) | Manual | Manual | Manual |
| HTTP long-polling fallback | No (WebSocket only) | No | No | Yes |

## When to choose `typed-topic-socket`

- Multiple UI components share one WebSocket connection and independently subscribe to overlapping topics (such as `ticker:btc`, `notifications`, or `doc:1`).
- You want strict TypeScript inference for event payloads without locking your backend into a proprietary server framework.
- You need predictable reconnect behavior (exponential backoff with full jitter, stability window before resetting backoff, custom `shouldReconnect` for auth close codes) and immediate half-open recovery.
- You use React, Vue 3, or Svelte (or plain TypeScript) and want zero runtime dependencies.

## When another tool fits better

- **Choose `socket.io-client`** if corporate proxies in your target environment block WebSockets and you need automatic HTTP long-polling fallback, or if your backend already runs a Socket.IO server.
- **Choose native `WebSocket`** if you stream raw binary media (audio, video, canvas frames) over a single channel without topic multiplexing or request/reply semantics.
- **Choose `reconnecting-websocket` or `partysocket`** if you only want a drop-in auto-reconnecting `WebSocket` instance and prefer to own your own framing, topic lifecycle, and UI bindings.
