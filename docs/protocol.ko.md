# 프로토콜

[English](./protocol.md)

## 기본 JSON 와이어 프로토콜

WebSocket 텍스트 메시지 하나가 `type` 필드를 가진 JSON 객체 하나입니다.

| 프레임 | 방향 | 예시 |
| --- | --- | --- |
| `join` | 클라이언트 → 서버 | `{"type":"join","topic":"doc:1"}` |
| `leave` | 클라이언트 → 서버 | `{"type":"leave","topic":"doc:1"}` |
| `event` | 양방향 | `{"type":"event","topic":"doc:1","event":"updated","payload":{"revision":2}}` |
| `ping` | 양방향 | `{"type":"ping"}` |
| `pong` | 양방향 | `{"type":"pong"}` |
| `reply` (성공) | 서버 → 클라이언트 | `{"type":"reply","ref":"1","ok":true,"payload":{}}` |
| `reply` (실패) | 서버 → 클라이언트 | `{"type":"reply","ref":"1","ok":false,"error":"not found"}` |

서버가 해야 할 일:

- 연결별로 `join`과 `leave`를 추적하고, 참여한 토픽의 이벤트만 보냅니다. join 확인 응답은 없습니다.
- `ping`에는 `pong`으로 답합니다.
- `ref`가 있는 `event`에는 같은 문자열 `ref`를 담은 `reply`를 한 번 보냅니다.
- 모든 `join`과 `event`의 권한을 확인합니다.

클라이언트는 해당 이벤트 이름의 핸들러를 가진 구독자가 있는 토픽에만 이벤트를 전달합니다. 실패 응답의 `error`가 문자열이면 `REPLY_ERROR`의 메시지가 되며, 원본 값은 `error.cause`로 읽을 수 있습니다.

바이너리 메시지와 형식이 잘못된 프레임은 `onProtocolError`에 전달하고 그 외에는 무시합니다.

```ts
createTopicSocket({
  url: 'wss://example.com/socket',
  onProtocolError: (error) => console.warn(error.code, error.cause),
})
```

## ProtocolAdapter 작성

```ts
interface ProtocolAdapter {
  encode(frame: TopicFrame): string | ArrayBufferLike | Blob | ArrayBufferView
  decode(data: unknown): TopicFrame
}
```

두 메서드는 모두 동기입니다. `decode`는 message 이벤트의 `data`를 받아 `TopicFrame`을 반환하거나 예외를 던져야 합니다. 다음 어댑터는 기본 프레임을 버전이 있는 봉투로 감쌉니다.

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

어댑터가 던진 오류는 `PROTOCOL_ERROR` 코드의 `TopicSocketError`로 전달됩니다.

- heartbeat를 사용하면 `ping`과 `pong`을 매핑하고, 아니면 `heartbeat: false`로 설정하세요.
- 응답을 연결할 수 있도록 `ref`를 보존하세요.
- 브라우저는 바이너리 메시지를 `Blob`으로 전달하므로 동기 디코딩이 불가능합니다. `createWebSocket`에서 `binaryType`을 지정하세요.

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
