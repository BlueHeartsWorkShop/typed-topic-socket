# 문제 해결

[English](./troubleshooting.md)

## Node.js 20: `WebSocket is not defined` 또는 미처리 `error` 이벤트

Node.js 20은 기본적으로 전역 `WebSocket`을 제공하지 않습니다. `ws` 같은 패키지로 `createWebSocket`을 주입하고, `onError`로 연결 오류를 관찰하세요.

```ts
import WebSocket from 'ws'
import { createTopicSocket } from 'typed-topic-socket'

const socket = createTopicSocket({
  url: 'wss://example.com/socket',
  createWebSocket: (url) => new WebSocket(url) as unknown as WebSocket,
  onError: (error) => console.error('socket error:', error),
})
```

`typed-topic-socket`은 생성된 모든 transport에 영구 `error` 리스너를 유지하므로, Node `EventEmitter` 기반 transport가 연결 거부나 조기 종료 시 프로세스를 강제 종료하지 않습니다.

## 인증 실패로 인한 무한 재연결 (close 코드 `1008` / `4001`)

서버가 핸드셰이크를 수락한 직후 인증 실패 코드로 연결을 닫는다면 `reconnect.shouldReconnect`로 재시도를 중단하세요.

```ts
const socket = createTopicSocket({
  url: 'wss://example.com/socket',
  reconnect: {
    shouldReconnect: (event) => event.code !== 1008 && event.code !== 4001,
  },
})
```

연결이 짧은 안정 구간을 유지하거나 첫 `pong`을 수신하기 전에는 백오프가 초기화되지 않으므로, `shouldReconnect`가 `true`를 반환하더라도 즉시 재연결 폭주가 발생하지 않습니다.

## React StrictMode 및 URL/토큰 변경

React 18/19 StrictMode에서 `useTopicSocket`은 마운트 카운터와 microtask를 사용해 `disconnect()`를 지연합니다. 동기적으로 다시 마운트되면 기존 소켓을 유지하므로 자식 컴포넌트의 mount effect에서 호출한 `send()`/`request()`가 `DISCONNECTED`로 실패하지 않습니다.

계정 전환이나 서명된 URL 갱신으로 `options.url`이 바뀌면, `useTopicSocket`이 이전 소켓을 종료하고 새 URL로 소켓을 다시 생성합니다.

## Vue 3 SSR 및 effect scope

컴포넌트 내부에서 `useTopicSocket`을 호출하면 `onMounted`에서 연결하므로 SSR 중 서버에서 실제 소켓이 열리지 않습니다. `useSocketStatus`도 `window`가 없는 서버 환경에서는 리스너를 등록하지 않습니다.

컴포넌트와 `effectScope()` 바깥에서 `useTopicSocket`을 호출하면 자동 정리 훅이 없으므로, 사용이 끝나면 직접 `socket.disconnect()`를 호출하세요.

## 송신 큐 오류 (`DISCONNECTED`)

`send()`와 `request()`는 호출 시점에 즉시 프레임을 인코딩합니다.

- 기본 JSON 어댑터에서 `BigInt`나 순환 참조처럼 직렬화할 수 없는 payload는 flush 시점에 조용히 버려지지 않고 호출 즉시 `TopicSocketError` (`PROTOCOL_ERROR`)를 발생시킵니다.
- `maxQueueSize`가 `0`이면 연결 전 `send()`/`request()` 호출 시 `DISCONNECTED` 오류가 발생합니다.
- 큐가 가득 차면 가장 오래된 항목이 제거되며, 해당 항목이 `request()`였다면 Promise가 `DISCONNECTED`로 거부됩니다.

## 네트워크 단절 시 Heartbeat 타임아웃

서버가 `ping`에 응답하지 않으면 `typed-topic-socket`은 코드 `4000`으로 연결을 닫고, closing handshake 지연을 기다리지 않고 즉시 재연결 절차로 전환합니다. 서버가 `{ "type": "ping" }`에 `{ "type": "pong" }`으로 응답하는지 확인하고, 서버에 애플리케이션 ping이 없다면 `heartbeat: false`로 비활성화하세요.

## 커스텀 `ProtocolAdapter` 디버깅

`decode()`가 예외를 던지거나 객체가 아닌 값을 반환할 때 원인을 확인하려면 `onProtocolError`를 전달하세요.

```ts
const socket = createTopicSocket({
  url: 'wss://example.com/socket',
  protocol: myAdapter,
  onProtocolError: (error, raw) => {
    console.warn('protocol error:', error.code, error.message, raw)
  },
})
```
