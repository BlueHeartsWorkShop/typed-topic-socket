# 선언형 YAML 스펙

[English](./yaml-spec.md)

`typed-topic-socket`은 런타임 의존성이 없는 YAML 스펙 툴체인을 `typed-topic-socket/spec` 하위 경로와 `typed-topic-socket` CLI로 제공합니다. 토픽, 이벤트, 요청/응답, 재연결, heartbeat 정책을 YAML에 한 번만 정의하면 검증, 런타임 컴파일, TypeScript 코드 생성에 그대로 활용할 수 있습니다.

::: tip 별도 YAML 파서가 필요하지 않습니다
`parseTopicSocketYaml`은 런타임 의존성 없이 내장되어 있습니다.
:::

## 빠른 예제

```yaml
# yaml-language-server: $schema=https://blueheartsworkshop.github.io/typed-topic-socket/topic-socket.schema.json
version: 1
url: wss://example.com/socket
reconnect:
  initialDelayMs: 500
  maxDelayMs: 10000
  maxAttempts: 10
heartbeat:
  intervalMs: 15000
  timeoutMs: 5000
maxQueueSize: 200
requestTimeoutMs: 5000
topics:
  chat:
    description: 실시간 채팅방 이벤트 및 요청
    events:
      message:
        type: object
        required: [id, text]
        properties:
          id: string
          text: string
          edited: boolean?
      typing: boolean
    requests:
      sendMessage:
        request:
          type: object
          required: [text]
          properties:
            text: string
        response:
          type: object
          required: [id]
          properties:
            id: string
```

## 지원하는 YAML 범위

내장 파서는 YAML의 일부만 읽습니다.

- 지원: 블록 매핑과 시퀀스, 한 줄짜리 `{ }`·`[ ]` 컬렉션, 작은따옴표·큰따옴표 문자열, `#` 주석, `null`·불리언·숫자 값.
- 거부: 블록 스칼라(`|`, `>`), 앵커, 별칭, 태그, 한 줄에 쓴 중첩 목록(`- - a`), 여러 문서, 탭 들여쓰기, 여러 줄에 걸친 컬렉션이나 문자열.

`|`, `>`, `&`, `*`, `!`로 시작하는 문자열과 `&`, `*`, `!`로 시작하는 키는 따옴표로 감싸세요.

## CLI 워크플로

패키지에 포함된 `typed-topic-socket` CLI를 사용합니다.

```sh
# YAML 스펙 파일 검증
npx typed-topic-socket validate ./topic-socket.yaml

# TypeScript 타입 및 헬퍼를 stdout으로 출력
npx typed-topic-socket generate ./topic-socket.yaml

# 결과를 파일로 저장 (-o 또는 --output)
npx typed-topic-socket generate ./topic-socket.yaml -o ./src/socket.generated.ts
```

검증에 실패하면 각 이슈(`path`, `code`, `message`)를 출력하고 종료 코드 `1`로 종료합니다.

## 프로그래밍 방식 API (`typed-topic-socket/spec`)

모든 스펙 헬퍼는 `typed-topic-socket/spec` 하위 경로에서 export됩니다.

```ts
import {
  TopicSocketSpecError,
  createTopicSocketFromSpec,
  generateTopicSocketTypes,
  parseTopicSocketYaml,
  validateTopicSocketSpec,
} from 'typed-topic-socket/spec'
```

### 파싱 및 검증

`parseTopicSocketYaml(yaml: string): TopicSocketSpec`는 YAML 문자열을 파싱하고 `validateTopicSocketSpec`까지 수행합니다. 실패하면 읽기 전용 `issues: readonly SpecValidationIssue[]` 배열(`{ path, code, message }`)을 담은 `TopicSocketSpecError`를 던집니다.

```ts
import { readFileSync } from 'node:fs'
import {
  TopicSocketSpecError,
  parseTopicSocketYaml,
  validateTopicSocketSpec,
} from 'typed-topic-socket/spec'

try {
  const raw = readFileSync('./topic-socket.yaml', 'utf8')
  const spec = parseTopicSocketYaml(raw)
  // JSON 등에서 이미 파싱된 객체가 있다면 바로 검증할 수 있습니다:
  const verified = validateTopicSocketSpec(spec)
  console.log(Object.keys(verified.topics))
} catch (error) {
  if (error instanceof TopicSocketSpecError) {
    for (const issue of error.issues) {
      console.error(`${issue.path}: [${issue.code}] ${issue.message}`)
    }
  }
}
```

### 런타임 컴파일

`createTopicSocketFromSpec<TIncoming, TOutgoing>(spec, overrides?)`는 `spec`을 검증하고 설정이 적용된 `TopicSocket<TIncoming, TOutgoing>`을 반환합니다.

YAML 스펙에 `url`이 없으면 `overrides.url`로 전달해야 합니다(둘 다 없으면 `missing_url` 코드의 `TopicSocketSpecError`가 발생합니다). 런타임 콜백과 어댑터는 `TopicSocketSpecBindings`로 주입할 수 있습니다.

- `url?: string`
- `createWebSocket?: TopicSocketOptions['createWebSocket']`
- `protocol?: TopicSocketOptions['protocol']`
- `onProtocolError?: TopicSocketOptions['onProtocolError']`
- `onError?: TopicSocketOptions['onError']`
- `shouldReconnect?: (event: CloseEventLike) => boolean`

```ts
import { createTopicSocketFromSpec, parseTopicSocketYaml } from 'typed-topic-socket/spec'

const spec = parseTopicSocketYaml(`
version: 1
url: wss://example.com/socket
topics:
  ticker:
    events:
      price:
        type: object
        required: [symbol, value]
        properties:
          symbol: string
          value: number
`)

const socket = createTopicSocketFromSpec(spec, {
  onError: (err) => console.error('Socket error:', err),
})

socket.connect()
```

### TypeScript 코드 생성

`generateTopicSocketTypes(spec: TopicSocketSpec): string`은 스펙을 검증한 뒤 다음을 export하는 TypeScript 모듈 문자열을 반환합니다.

- `TopicName` — 토픽 이름 유니온 타입
- `TopicEventMap`, `TopicRequestMap` — 토픽별 이벤트 및 요청/응답 맵
- `TopicEventPayload<Topic, Event>`, `TopicRequestPayload<Topic, Request>`, `TopicResponsePayload<Topic, Request>`
- `createTypedTopicSocket(options: TopicSocketOptions): TopicSocket`
- `subscribeTopic(socket, topic, handlers)`
- `sendTopic(socket, topic, event, payload)`
- `requestTopic(socket, topic, request, payload, options?)`

```ts
import { generateTopicSocketTypes, parseTopicSocketYaml } from 'typed-topic-socket/spec'

const spec = parseTopicSocketYaml(yamlSource)
const tsCode = generateTopicSocketTypes(spec)
```

## 스키마 레퍼런스

JSON Schema 파일은 패키지 내 `schema/topic-socket.schema.json`에 포함됩니다.

- `$id`: `https://blueheartsworkshop.github.io/typed-topic-socket/topic-socket.schema.json`
- Draft: JSON Schema `2020-12`
- `additionalProperties: false`

### 최상위 필드

| 필드 | 필수 | 타입 | 설명 |
| --- | --- | --- | --- |
| `topics` | 예 | `Record<string, TopicSpec>` | 토픽 정의 맵(최소 1개 이상). |
| `version` | 아니요 | `1` | 스펙 형식 버전. |
| `url` | 아니요 | `string` (minLength 1) | WebSocket 엔드포인트 URL(런타임 `overrides.url`로 대체 가능). |
| `reconnect` | 아니요 | `false \| ReconnectSpec` | `false`면 재연결 비활성화, 객체면 `{ initialDelayMs?, maxDelayMs?, maxAttempts? }`. |
| `heartbeat` | 아니요 | `false \| HeartbeatSpec` | `false`면 heartbeat 비활성화, 객체면 `{ intervalMs?, timeoutMs? }`. |
| `maxQueueSize` | 아니요 | 정수 (`>= 0`) | 연결 끊김 중 송신 큐 최대 크기. |
| `requestTimeoutMs` | 아니요 | 정수 (`>= 0`) | `request()` 기본 타임아웃(ms). |

### 토픽 항목 (`TopicSpec`)

| 필드 | 타입 | 설명 |
| --- | --- | --- |
| `description` | `string` | 선택적 설명. |
| `events` | `Record<string, FieldTypeSpec>` | 이벤트 이름별 payload 스키마. |
| `requests` | `Record<string, TopicRequestSpec>` | 요청 이름별 `{ request?: FieldTypeSpec, response?: FieldTypeSpec }`. |

### 필드 타입 (`FieldTypeSpec`)

- **기본형**: `'string'`, `'number'`, `'boolean'`, `'unknown'`, `'null'`
- **선택적 기본형**: `'string?'`, `'number?'`, `'boolean?'`, `'unknown?'`, `'null?'` (`<type> | undefined`로 생성)
- **객체**: `{ type: 'object', properties?: Record<string, FieldTypeSpec>, required?: string[] }` (`properties`가 비어 있으면 `Record<string, unknown>`)
- **배열**: `{ type: 'array', items?: FieldTypeSpec }` (`items` 생략 시 `unknown`)
- **열거형**: `{ type: 'enum', values: (string | number | boolean)[] }` (`values`가 비어 있으면 `never`)

### 보안 참고 사항

프로토타입 오염을 방지하기 위해 `__proto__`, `constructor`, `prototype` 키는 파서와 검증기 모두에서 거부됩니다. YAML 파서는 탭 들여쓰기도 거부합니다.

[가이드](./guide.ko.md) · [프레임워크](./frameworks.ko.md) · [API 레퍼런스](./api.ko.md)
