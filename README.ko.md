# typed-topic-socket

[![CI](https://github.com/BlueHeartsWorkShop/typed-topic-socket/actions/workflows/ci.yml/badge.svg)](https://github.com/BlueHeartsWorkShop/typed-topic-socket/actions/workflows/ci.yml)
[![Docs](https://github.com/BlueHeartsWorkShop/typed-topic-socket/actions/workflows/docs.yml/badge.svg)](https://blueheartsworkshop.github.io/typed-topic-socket/ko/)
[![npm version](https://img.shields.io/npm/v/typed-topic-socket.svg)](https://www.npmjs.com/package/typed-topic-socket)
[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](https://www.npmjs.com/package/typed-topic-socket?activeTab=dependencies)

[English](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/README.md) · **한국어** · [문서](https://blueheartsworkshop.github.io/typed-topic-socket/ko/)

WebSocket 연결 하나에서 여러 토픽을 구독하는 TypeScript 클라이언트입니다. 코어의 런타임 의존성은 없으며 React, Vue 3, Svelte 어댑터를 별도 경로에서 가져올 수 있습니다.

## 설치

```sh
pnpm add typed-topic-socket
```

타입 선언에는 TypeScript 5.4 이상이 필요합니다. 클라이언트는 전역 `WebSocket`을 사용하므로, 전역 객체가 없는 런타임(예: Node.js 20)에서는 `createWebSocket`을 전달하세요.

## 빠른 시작

```ts
import { createTopicSocket } from 'typed-topic-socket'

type Incoming = { updated: { revision: number } }
type Outgoing = { snapshot: { includeContent: boolean } }

const socket = createTopicSocket<Incoming, Outgoing>({
  url: 'wss://example.com/socket',
})

const unsubscribe = socket.subscribe('doc:1', {
  updated: ({ revision }) => console.log(revision),
})

socket.connect()
const snapshot = await socket.request('doc:1', 'snapshot', { includeContent: true })

unsubscribe()
socket.disconnect()
```

응답이 필요 없는 이벤트는 `send(topic, event, payload)`로 보냅니다. `request(topic, event, payload, options?)`의 응답 값은 `unknown`이므로 사용 전에 검증하세요. 기본 타임아웃은 호출 시점부터 10초입니다. `subscribe`와 `request`는 옵션으로 `AbortSignal`을 받습니다.

## 동작

첫 구독자가 토픽에 참여하면 `join`을 보내고 마지막 구독이 끝나면 `leave`를 보냅니다. 연결이 열리면 활성 토픽에 다시 참여한 뒤 대기 중인 프레임을 순서대로 전송합니다. 기본 큐 크기는 100이며 가득 차면 가장 오래된 프레임을 제거합니다. 이때 제거된 요청은 `DISCONNECTED`로 거부됩니다. 이미 전송한 요청은 연결이 닫히면 거부됩니다. 아직 전송하지 않은 요청은 타임아웃이나 취소가 발생하지 않으면 자동 재연결 후 전송됩니다.

`disconnect()`는 큐를 비우고 모든 대기 요청을 거부합니다. 상태가 `closed`인 동안 `send`는 예외를 던지고 `request`는 `DISCONNECTED`로 거부됩니다. `connect()`를 다시 호출하면 구독자가 남아 있는 토픽에 다시 참여합니다.

`getStatus()`로 현재 상태를 읽고 `onStatusChange(listener)`로 이후 변경을 구독합니다. `getActiveTopics()`, `getSubscriberCount(topic)`, `getQueueSize()`로 구독과 대기열을 확인할 수 있습니다.

## 옵션

| 옵션 | 기본값 |
| --- | --- |
| `url` | 필수 |
| `maxQueueSize` | `100` |
| `requestTimeoutMs` | `10000` |
| `reconnect` | 상한 500ms에서 시작해 최대 30초인 full jitter. `online` 이벤트가 현재 지연을 건너뜁니다. |
| `heartbeat` | 25초마다 ping, pong 제한 10초 |
| `protocol` | `defaultJsonProtocolAdapter` |
| `createWebSocket` | 전역 `WebSocket` 생성자 |
| `onProtocolError` | 없음 |
| `onError` | 없음 |

`reconnect` 또는 `heartbeat`를 `false`로 설정해 각 기능을 끌 수 있습니다. `reconnect.shouldReconnect(event)`를 전달하면 특정 close 이벤트(예: 인증 실패 코드)에서 재연결을 중단할 수 있습니다. 재연결 횟수는 기본적으로 제한이 없습니다. `reconnect.maxAttempts`를 지정하면 연속 실패가 그 횟수에 도달한 뒤 상태가 `closed`가 되고, 큐를 비우며 대기 요청은 `DISCONNECTED`로 거부됩니다. 백오프 횟수는 연결이 안정화 구간(`min(initialDelayMs, 1000)`ms)을 지나거나 `pong`을 수신한 뒤에 초기화됩니다.

## YAML 스펙과 코드 생성

YAML 파일에 토픽과 페이로드 타입을 선언합니다:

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

런타임 의존성이 없는 CLI로 검증하거나 타입 도우미를 생성합니다:

```sh
npx typed-topic-socket validate socket.yaml
npx typed-topic-socket generate socket.yaml -o socket-types.ts
```

```ts
import { createTopicSocketFromSpec, generateTopicSocketTypes, parseTopicSocketYaml } from 'typed-topic-socket/spec'
```

`parseTopicSocketYaml`은 의존성 없는 YAML 부분집합을 파싱하고, `validateTopicSocketSpec`은 알 수 없는 키, 음수·비유한 숫자, 프로토타입 오염 키를 거부하며, `createTopicSocketFromSpec(spec, overrides?)`은 스펙의 URL 또는 `overrides.url`로 클라이언트를 생성합니다. `generateTopicSocketTypes`는 `TopicName`, `TopicEventMap`, `TopicRequestMap`과 타입 도우미를 생성합니다. Draft 2020-12 JSON Schema는 `schema/topic-socket.schema.json`에 있습니다.

## JSON 프레임

| `type` | 그 밖의 필드 |
| --- | --- |
| `join`, `leave` | `topic` |
| `event` | `topic`, `event`, `payload`, 요청일 때 `ref` |
| `ping`, `pong` | 없음 |
| `reply` | 요청의 `ref`, boolean `ok`, 성공 시 `payload` 또는 실패 시 `error` (선택) |

서버는 응답에 요청의 문자열 `ref`를 그대로 담고, `ping`에는 `pong`으로 답해야 합니다. 다른 인코딩이 필요하면 `ProtocolAdapter`를 전달하세요. 잘못된 형식의 수신 프레임은 `onProtocolError`가 제공된 경우 그곳으로 보고됩니다. 요청 실패는 `TopicSocketError`를 사용하며, 코드는 `TIMEOUT`, `ABORTED`, `DISCONNECTED`, `REPLY_ERROR`, `PROTOCOL_ERROR`입니다.

## 어댑터

- **React** (`typed-topic-socket/react`)는 `useTopicSocket`, `useSocketStatus`, `useTopic`을 제공합니다. StrictMode에 안전하며 `url`이 바뀌면 소켓을 재생성하고, 현재 토픽의 최신 핸들러를 호출합니다.
- **Vue 3** (`typed-topic-socket/vue`)는 같은 이름의 composable을 제공합니다. SSR에 안전하며(`onMounted` 연결) 활성 effect scope에서 호출하세요. 상태는 읽기 전용 ref이고, 토픽과 `enabled`는 값, ref, getter로 전달할 수 있습니다.
- **Svelte 4·5** (`typed-topic-socket/svelte`)는 `createStatusStore`와 `createTopicStore(socket, topic, event, initialValue, reducer?)`를 제공합니다. 토픽 store는 구독자가 있는 동안 소켓 토픽을 구독하며 구독자 예외를 격리합니다.

React와 Vue의 `useTopic`에서 토픽을 `null`이나 `undefined`로 전달하거나 `enabled`를 `false`로 설정하면 구독을 건너뜁니다.

## 문서

- [가이드](https://blueheartsworkshop.github.io/typed-topic-socket/ko/guide)
- [프레임워크](https://blueheartsworkshop.github.io/typed-topic-socket/ko/frameworks)
- [프로토콜](https://blueheartsworkshop.github.io/typed-topic-socket/ko/protocol)
- [비교](https://blueheartsworkshop.github.io/typed-topic-socket/ko/comparison)
- [문제 해결](https://blueheartsworkshop.github.io/typed-topic-socket/ko/troubleshooting)
- [API 레퍼런스](https://blueheartsworkshop.github.io/typed-topic-socket/ko/api)
- [릴리스](https://blueheartsworkshop.github.io/typed-topic-socket/ko/releasing)

[변경 이력](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/CHANGELOG.ko.md) · [기여 안내](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/CONTRIBUTING.md) · [보안 정책](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/SECURITY.md) · [MIT 라이선스](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/LICENSE)

## 엔지니어링 노트

설계 배경과 핵심 아키텍처 트레이드오프는 기술 블로그에서 자세히 다룹니다:

- [참조 카운트 토픽 멀티플렉싱과 React StrictMode 웹소켓 생명주기](https://blueheartsworkshop.github.io/notes/typed-topic-socket-refcount.html)
