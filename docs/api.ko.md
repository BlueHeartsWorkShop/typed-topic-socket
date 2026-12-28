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
