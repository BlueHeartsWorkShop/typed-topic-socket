# 가이드

[English](./guide.md)

## 시작하기

```sh
pnpm add typed-topic-socket
```

수신 이벤트 맵과 송신 이벤트 맵을 선언합니다. 키는 이벤트 이름, 값은 payload 타입입니다.

```ts
import { createTopicSocket } from 'typed-topic-socket'

type Incoming = {
  price: { value: number }
  notice: { message: string }
}
type Outgoing = {
  snapshot: { depth: number }
  seen: { id: string }
}

const socket = createTopicSocket<Incoming, Outgoing>({
  url: 'wss://example.com/socket',
})

const unsubscribe = socket.subscribe('ticker:btc', {
  price: ({ value }) => console.log(value),
})

socket.connect()
```

이벤트 맵은 컴파일 타임 타입일 뿐이며, 수신 payload를 런타임에 검증하지 않습니다.

클라이언트는 전역 `WebSocket`을 사용합니다. 전역 객체가 없는 런타임에서는 [`createWebSocket`](./api.ko.md)을 전달하세요.

## 상태 머신

| 이전 상태 | 계기 | 다음 상태 |
| --- | --- | --- |
| `idle` | `connect()` | `connecting` |
| `connecting`, `reconnecting` | 소켓 열림 | `open` |
| `connecting`, `open` | 소켓 닫힘 | `reconnecting` |
| `reconnecting` | 지연 종료 또는 `online` | 다음 시도 중에도 `reconnecting` 유지 |
| `connecting`, `open`, `reconnecting` | 재연결이 꺼졌거나 횟수를 다 쓴 상태에서 닫힘 | `closed` |
| 모든 상태 | `disconnect()` | `closed` |
| `closed` | `connect()` | `connecting` |

상태가 `connecting`, `open`, `reconnecting`이면 `connect()`는 아무 일도 하지 않습니다.

```ts
const stop = socket.onStatusChange((status) => console.log(status))
console.log(socket.getStatus())
stop()
```

`onStatusChange`는 이후의 변경만 알려 주며, 현재 상태로 리스너를 호출하지 않습니다.

## 참조 카운팅 구독

여러 구독자가 한 토픽을 공유할 수 있습니다. 첫 구독만 `join`을 보내고, 마지막 구독 해제만 `leave`를 보냅니다.

```ts
const offA = socket.subscribe('metrics:cpu', {})   // 열려 있으면 join 전송
const offB = socket.subscribe('metrics:cpu', {})   // 프레임 없음
socket.getSubscriberCount('metrics:cpu')           // 2
offA()                                             // 프레임 없음
offB()                                             // 열려 있으면 leave 전송
```

해제 함수는 여러 번 호출해도 안전합니다. `AbortSignal`도 사용할 수 있습니다.

```ts
const controller = new AbortController()
socket.subscribe('notifications', {
  notice: ({ message }) => console.log(message),
}, { signal: controller.signal })

controller.abort()
```

연결이 열리기 전에 구독해도 됩니다. 재연결을 포함해 연결이 열릴 때마다 활성 토픽에 참여합니다.

## 재연결, 백오프, jitter

예기치 않게 닫히면 `n`번째(0부터) 시도 전의 지연은 0 이상 `min(maxDelayMs, initialDelayMs × 2ⁿ)` 미만의 무작위 값입니다.

```ts
createTopicSocket({
  url: 'wss://example.com/socket',
  reconnect: { initialDelayMs: 500, maxDelayMs: 30_000, maxAttempts: 10 },
})
```

- `maxAttempts`를 지정하지 않으면 무제한 시도합니다. 재시도 횟수는 연결이 `min(initialDelayMs, 1000)` ms 동안 유지된 뒤, 또는 `pong`을 받았을 때만 초기화됩니다. 단, 닫힌 클라이언트에서 `connect()`를 다시 호출하면 0부터 다시 셉니다.
- 횟수를 다 쓰면 상태가 `closed`가 되고, 큐를 비우며, 대기 요청은 `DISCONNECTED`로 거부됩니다.
- `reconnect: false`는 재연결을 끕니다.

### online 복구

재시도를 기다리는 중에 전역 `online` 이벤트가 발생하면 남은 지연을 건너뛰고 바로 연결합니다. 브라우저처럼 `globalThis`가 이벤트를 지원하는 환경에서 동작합니다.

## 송신 FIFO 큐

소켓이 열려 있지 않을 때의 `send`와 `request`는 큐에 쌓이며, 토픽 참여 후 순서대로 전송됩니다.

```ts
socket.send('doc:1', 'seen', { id: 'a1' })
socket.getQueueSize()
```

- `maxQueueSize` 기본값은 100입니다. 가득 차면 가장 오래된 프레임을 버립니다. 버려진 `send`는 조용히 사라지고, 버려진 `request`는 `DISCONNECTED`로 거부됩니다.
- `maxQueueSize: 0`은 큐를 끕니다. 열려 있지 않으면 `send`는 예외를 던지고 `request`는 거부됩니다.
- `disconnect()`는 큐를 비웁니다.
- `closed` 상태에서는 `send`가 예외를 던지고 `request`가 거부됩니다. 먼저 `connect()`를 호출하세요.

## Heartbeat

열려 있는 동안 `intervalMs`(25초)마다 `ping`을 보냅니다. `timeoutMs`(10초) 안에 `pong`이 없으면 코드 `4000`으로 transport를 닫고 일반 재연결 흐름을 따릅니다. 서버의 `ping`에는 `pong`으로 답합니다.

```ts
createTopicSocket({
  url: 'wss://example.com/socket',
  heartbeat: { intervalMs: 15_000, timeoutMs: 5_000 },
})
```

서버가 `ping`에 응답하지 않으면 `heartbeat: false`로 설정하세요.

## 요청과 확인 응답

`request`는 `ref`를 붙여 이벤트를 보내고, 서버가 같은 `ref`의 `reply`를 보내면 완료됩니다.

```ts
import { TopicSocketError } from 'typed-topic-socket'

const controller = new AbortController()

try {
  const reply = await socket.request(
    'ticker:btc',
    'snapshot',
    { depth: 10 },
    { timeoutMs: 3_000, signal: controller.signal },
  )
  console.log(reply) // unknown: 사용 전에 검증
} catch (error) {
  if (error instanceof TopicSocketError) console.error(error.code)
}
```

타임아웃은 `request` 호출 시점부터 계산하므로 큐에서 기다린 시간도 포함됩니다. 이미 전송한 요청은 연결이 닫히면 거부되며 다시 보내지 않습니다. 큐에 있는 요청은 타임아웃이나 취소 전까지 자동 재연결 후에도 유지됩니다.

요청은 해당 토픽을 구독하지 않습니다. 서버 쪽 규약은 [프로토콜](./protocol.ko.md)을 참고하세요.

### CLI

패키지에는 `typed-topic-socket`을 통해 접근할 수 있는 일반적인 spec 관련 작업을 위한 CLI가 포함되어 있습니다:

- `typed-topic-socket validate <spec-file>` — YAML 스펙 파일을 검증하고, 유효하면 코드 0으로 종료하거나, 유효하지 않으면 코드 1로 종료하고 검증 오류를 출력합니다.
- `typed-topic-socket generate <spec-file>` — YAML 스펙 파일을 읽고 생성된 TypeScript 타입을 stdout에 출력하며, 이를 `.ts` 파일로 리디렉션할 수 있습니다.

사용 방법:

```bash
# 스펙 검증
typed-topic-socket validate spec.yaml

# 스펙으로부터 타입 생성
typed-topic-socket generate spec.yaml > types.ts
```

### JSON Schema

 [`schema/topic-socket.schema.json`](https://blueheartsworkshop.github.io/typed-topic-socket/topic-socket.schema.json)에 있는 JSON 스펙은 JSON Schema Draft 2020-12을 기준으로 토픽 스펙에 대한-first-class 스키마 검증을 제공합니다. [Ajv](https://ajv.js.org/), [jsome](https://github.com/brimdata/jsome) 또는 어떤 JSON Schema 검증기와도 사용하여 스펙 객체를 검증하는 데 사용할 수 있습니다.

### 코드젠 사용

검증된 `TopicSocketSpec`와 함께 `generateTopicSocketTypes`를 실행하여 이벤트 맵, 요청 맵, payload 타입을 위한 TypeScript 타입을 생성합니다. 생성된 타입에는 `TopicName`, `TopicEventMap`, `TopicRequestMap`, `TopicEventPayload`, `TopicResponsePayload`, 그리고 도우미 함수(`subscribeTopic`, `sendTopic`, `requestTopic`)가 포함됩니다. YAML 선언적 spec 워크플로우를 사용할 때 특히 유용합니다 — YAML을 파싱하고, 검증한 다음, 타입이 있는 프레임워크 어댑터와 사용하기 위해 타입을 생성합니다.

예시:

```ts
import { readFileSync } from 'node:fs'
import { parseTopicSocketYaml, validateTopicSocketSpec, generateTopicSocketTypes } from 'typed-topic-socket/spec'

const yaml = readFileSync('spec.yaml', 'utf8')
const spec = validateTopicSocketSpec(parseTopicSocketYaml(yaml))
const types = generateTopicSocketTypes(spec)
```
