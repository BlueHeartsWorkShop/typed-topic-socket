# API 레퍼런스

[English](./api.md)

## `typed-topic-socket`

값 export: `createTopicSocket`, `defaultJsonProtocolAdapter`, `TopicSocketError`.

### `createTopicSocket`

```ts
function createTopicSocket<
  TIncoming extends object = Record<string, unknown>,
  TOutgoing extends object = Record<string, unknown>,
>(options: TopicSocketOptions): TopicSocket<TIncoming, TOutgoing>
```

`idle` 상태의 클라이언트를 만듭니다. `connect()`를 호출하기 전에는 연결하지 않습니다. 숫자 옵션이 0 이상의 안전한 정수가 아니거나, 시간 값이 `2147483647`을 넘거나, 재연결 지연·heartbeat 간격·heartbeat 제한 시간이 `1`보다 작으면 `RangeError`를 던집니다.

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

| 옵션 | 기본값 | 비고 |
| --- | --- | --- |
| `url` | 필수 | 시도할 때마다 `createWebSocket`에 전달 |
| `createWebSocket` | `(url) => new WebSocket(url)` | 예외를 던지면 재연결 예약 |
| `protocol` | `defaultJsonProtocolAdapter` | |
| `reconnect.initialDelayMs` | `500` | |
| `reconnect.maxDelayMs` | `30000` | |
| `reconnect.maxAttempts` | 무제한 | 연속 실패 횟수. 안정되기 전에 닫힌 연결도 포함 |
| `reconnect.shouldReconnect` | 항상 `true` | `false`를 반환하면 `closed`로 종료(예: `1008`, `4001`). 클라이언트가 스스로 연결을 버릴 때는 호출하지 않음 |
| `heartbeat.intervalMs` | `25000` | |
| `heartbeat.timeoutMs` | `10000` | |
| `maxQueueSize` | `100` | `0`이면 큐 비활성화 |
| `requestTimeoutMs` | `10000` | |
| `onProtocolError` | 없음 | 받을 호출자가 없는 프로토콜 오류 |
| `onError` | 없음 | `createWebSocket` 예외, transport `error` 이벤트, 전송 실패. 콜백이 던진 예외는 무시 |

연결이 `min(initialDelayMs, 1000)` ms 동안 유지되거나 pong을 받으면 백오프를 초기화합니다. 송신 프레임은 `send`·`request` 호출 시점에 인코딩하므로 직렬화 오류가 바로 드러납니다. 큐를 비우는 중 전송에 실패한 프레임은 다음 연결을 위해 큐에 남습니다.

### `TopicSocket<TIncoming, TOutgoing>`

| 메서드 | 설명 |
| --- | --- |
| `connect(): void` | `idle`·`closed`에서 연결 시작. 그 외에는 아무 일도 없음 |
| `disconnect(): void` | 연결을 닫고 큐를 비우며 대기 요청을 거부. 구독은 유지 |
| `getStatus(): SocketStatus` | 현재 상태 |
| `onStatusChange(listener): () => void` | 이후 변경 관찰. 해제 함수 반환 |
| `getActiveTopics(): string[]` | 구독자가 있는 토픽 |
| `getSubscriberCount(topic): number` | 토픽의 구독자 수 |
| `getQueueSize(): number` | 전송 대기 프레임 수 |
| `subscribe(topic, handlers, options?): () => void` | 구독자 추가. 이미 abort된 signal이면 추가하지 않음 |
| `send(topic, event, payload): void` | 이벤트를 보내거나 큐에 추가. 불가능하면 `TopicSocketError` 발생 |
| `request(topic, event, payload, options?): Promise<unknown>` | 이벤트를 보내고 응답을 대기 |

`event`는 `TOutgoing`의 키여야 하며 `payload`는 해당 값 타입이어야 합니다.

이벤트 핸들러나 상태 리스너가 던진 예외는 microtask에서 다시 던지므로 다른 리스너는 계속 실행됩니다.

### `SubscriptionOptions`, `RequestOptions`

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

| 코드 | 의미 |
| --- | --- |
| `TIMEOUT` | 제한 시간 안에 응답 없음 |
| `ABORTED` | 요청의 signal이 abort됨 |
| `DISCONNECTED` | 연결 종료, 전송 실패, 큐에서 제거 |
| `REPLY_ERROR` | 서버가 `ok: false`로 응답. `cause`에 `error` 보관 |
| `PROTOCOL_ERROR` | 프로토콜 어댑터 실패 |

### 프로토콜 타입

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

`defaultJsonProtocolAdapter`는 [JSON 프로토콜](./protocol.ko.md)을 구현합니다.

### YAML 선언적 spec API

이 패키지는 `TopicSocket`을 구성하기 위한 YAML-first 선언적 사양을 제공합니다. spec은 TypeScript 옵션을 작성하지 않고도 완전히 YAML 문서로부터 소켓을 생성하는 데 사용할 수 있습니다.

- `parseTopicSocketYaml(yaml: string): TopicSocketSpec` — YAML 문자열을 검증된 `TopicSocketSpec` 객체로 파싱합니다. 외부 런타임 종속성이 없는 제로-디펜던시 파서입니다.
- `validateTopicSocketSpec(input: unknown): TopicSocketSpec` — 스펙 객체를 토픽 스펙에 맞게 엄격히 검증합니다. 최상위 키(`version`, `url`, `reconnect`, `heartbeat`, `maxQueueSize`, `requestTimeoutMs`, `topics`)를 강제하고, 미 알려진 키를 거부하며, 숫자/문자열/열거/객체/배열에 대한 타입 검증을 수행하고, 구조적 제약 조건(예: `topics`는 비어있지 않은 객체여야 함)을 적용합니다.
- `createTopicSocketFromSpec(spec: TopicSocketSpec | unknown, overrides?: TopicSocketSpecBindings): TopicSocket` — 검증된 spec 객체로부터 `TopicSocket` 인스턴스를 생성하여 선언적 스펙과 런타이 연결을 다리밟습니다.
- `generateTopicSocketTypes(spec: TopicSocketSpec): string` — 스펙으로부터 TypeScript 타입을 생성합니다: `TopicName` 연합, `TopicEventMap`, `TopicRequestMap`, `TopicEventPayload`, `TopicResponsePayload`, 그리고 도우미 함수(`subscribeTopic`, `sendTopic`, `requestTopic`). `TS2536` 조건부 타입 오류를 수정합니다.

### CLI

패키지에는 일반적인 spec 관련 작업을 위한 CLI가 포함되어 있습니다:

- `typed-topic-socket validate <spec-file>` — YAML 스펙 파일을 검증하고, 유효하면 코드 0으로 종료하거나, 유효하지 않으면 코드 1로 종료하고 검증 오류를 출력합니다.
- `typed-topic-socket generate <spec-file>` — YAML 스펙 파일을 읽고 생성된 TypeScript 타입을 stdout에 출력하며, 이를 `.ts` 파일로 리디렉션할 수 있습니다.

사용 방법:

```bash
# 스펙 검증
typed-topic-socket validate spec.yaml

# 스펙으로부터 타입 생성
typed-topic-socket generate spec.yaml > types.ts
```

### JSON Schema Draft 2020-12

 [`schema/topic-socket.schema.json`](https://blueheartsworkshop.github.io/typed-topic-socket/topic-socket.schema.json)에 있는 JSON 스펙은 토픽 스펙에 대한-first-class 스키마 검증을 제공합니다. [Draft 2020-12](https://json-schema.org/specification/json-schema-validation/2020-12/)을 기준으로 하며, `version`, `url`, `reconnect`, `heartbeat`, `maxQueueSize`, `requestTimeoutMs`, `topics`(중요 `description`, `events`, `requests` 포함), 필드 타입(`string`, `number`, `boolean`, `unknown`, `null` 및 선택적 변형), 객체/열거/배열 필드 정의, 금지된 키(`__proto__`, `constructor`, `prototype`)를 모두 지원합니다. [Ajv](https://ajv.js.org/), [jsome](https://github.com/brimdata/jsome) 또는 어떤 JSON Schema 검증기와도 사용할 수 있습니다.

### 코드젠 사용

검증된 `TopicSocketSpec`와 함께 `generateTopicSocketTypes`를 실행하여 이벤트 맵, 요청 맵, payload 타입을 위한 TypeScript 타입을 생성합니다. 생성된 타입에는 다음과 같은 항목이 포함됩니다.

- `TopicName` — 모든 topic 이름의 연합
- `TopicEventMap` - 주제/이벤트별 payload 유형을 갖는 이벤트 맵
- `TopicRequestMap` - 주제/요청별 `request`/`response` 필드 유형을 갖는 요청 맵
- `TopicEventPayload<Topic, Event>` - 주제/이벤트에 대한 payload 유형
- `TopicResponsePayload<Topic, Request>` - 주제/요청에 대한 응답 payload 유형
- 도우미 함수: `createTypedTopicSocket`, `subscribeTopic`, `sendTopic`, `requestTopic`

예시:

```ts
import { readFileSync } from 'node:fs'
import { generateTopicSocketTypes, parseTopicSocketYaml, validateTopicSocketSpec } from 'typed-topic-socket/spec'

const yaml = readFileSync('spec.yaml', 'utf8')
const spec = validateTopicSocketSpec(parseTopicSocketYaml(yaml))
const types = generateTopicSocketTypes(spec)
```

### 그 밖의 타입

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

`Readable` 타입은 이 하위 경로에서 export합니다. 위 어댑터 시그니처는 간결하게 쓰기 위해 일부 제네릭과 인자 타입을 생략했습니다. 동작은 [프레임워크](./frameworks.ko.md)를 참고하세요.
