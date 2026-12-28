# Protocol

[한국어](./protocol.ko.md)

## Default JSON wire protocol

Each WebSocket text message is one JSON object with a `type` field.

| Frame | Direction | Example |
| --- | --- | --- |
| `join` | client → server | `{"type":"join","topic":"doc:1"}` |
| `leave` | client → server | `{"type":"leave","topic":"doc:1"}` |
| `event` | both | `{"type":"event","topic":"doc:1","event":"updated","payload":{"revision":2}}` |
| `ping` | both | `{"type":"ping"}` |
| `pong` | both | `{"type":"pong"}` |
| `reply` (success) | server → client | `{"type":"reply","ref":"1","ok":true,"payload":{}}` |
| `reply` (failure) | server → client | `{"type":"reply","ref":"1","ok":false,"error":"not found"}` |

A server should:

- Track `join` and `leave` per connection and send events only for joined topics. There is no join acknowledgement.
- Answer `ping` with `pong`.
- For an `event` with a `ref`, send one `reply` that echoes the same string `ref`.
- Authorize each `join` and `event`.

The client dispatches an event only if the topic has a subscriber with a handler for that event name. A string `error` in a failed reply becomes the message of the `REPLY_ERROR`; the raw value is available as `error.cause`.

Binary messages and malformed frames are reported to `onProtocolError` and otherwise ignored.

```ts
createTopicSocket({
  url: 'wss://example.com/socket',
  onProtocolError: (error) => console.warn(error.code, error.cause),
})
```

## Writing a ProtocolAdapter

```ts
interface ProtocolAdapter {
  encode(frame: TopicFrame): string | ArrayBufferLike | Blob | ArrayBufferView
  decode(data: unknown): TopicFrame
}
```

Both methods are synchronous. `decode` receives the `data` of the message event and must return a `TopicFrame` or throw. This adapter wraps the default frames in a versioned envelope:

```ts
import {
  TopicSocketError,
  createTopicSocket,
  defaultJsonProtocolAdapter,
  type ProtocolAdapter,
} from 'typed-topic-socket'

const envelopeProtocol: ProtocolAdapter = {
  encode(frame) {
    return JSON.stringify({ v: 1, data: frame })
  },
  decode(data) {
    if (typeof data !== 'string') {
      throw new TopicSocketError('PROTOCOL_ERROR', 'Expected text')
    }
    const envelope = JSON.parse(data) as { v?: unknown; data?: unknown }
    if (envelope.v !== 1) {
      throw new TopicSocketError('PROTOCOL_ERROR', 'Unsupported version')
    }
    return defaultJsonProtocolAdapter.decode(JSON.stringify(envelope.data))
  },
}

const socket = createTopicSocket({
  url: 'wss://example.com/socket',
  protocol: envelopeProtocol,
})
```

Errors thrown by an adapter surface as `TopicSocketError` with code `PROTOCOL_ERROR`.

- Map `ping` and `pong` if the heartbeat is enabled, or set `heartbeat: false`.
- Preserve `ref` so replies can be matched.
- Browsers deliver binary messages as `Blob`, which cannot be decoded synchronously. Set `binaryType` in `createWebSocket`:

```ts
createTopicSocket({
  url: 'wss://example.com/socket',
  createWebSocket: (url) => {
    const transport = new WebSocket(url)
    transport.binaryType = 'arraybuffer'
    return transport
  },
})
```
