# 변경 이력

이 프로젝트의 주요 변경 사항을 기록합니다.

형식은 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/)를 따르며, 버전은 [유의적 버전](https://semver.org/lang/ko/spec/v2.0.0.html)을 사용합니다.

[English](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/CHANGELOG.md)

## [Unreleased]

### 변경 (호환성 깨짐)

- YAML 파서: `|`, `>`, `&`, `*`, `!`로 시작하는 따옴표 없는 값은 이제 문자열이 아니라 오류입니다(예: `>=`, `!important`). 따옴표로 감싸세요
- YAML 파서: `&`, `*`, `!`로 시작하는 따옴표 없는 키와 한 줄에 쓴 중첩 목록(`- - a`)은 이제 오류입니다. 텍스트로 쓰려면 따옴표로 감싸세요
- YAML 파서: 따옴표 없는 텍스트 안의 따옴표 뒤 ` #`는 이제 주석입니다. `say "hi # there"`는 `say "hi`로 읽히므로 전체를 따옴표로 감싸세요
- YAML 파서: 여러 문서는 이제 합쳐지지 않고 오류입니다
- YAML 파서: `{ }` 안에서는 뒤에 공백이 있는 콜론이 키와 값을 나눕니다. `{description:re: x}`는 알 수 없는 키가 되므로 첫 콜론 뒤에 공백을 넣으세요
- YAML 파서: 따옴표 없는 텍스트 중간의 따옴표는 더 이상 뒤의 문자를 보호하지 않습니다. `- Use one of, "type: topic"` 같은 목록 항목은 이제 매핑으로 읽히고, `{ }`·`[ ]` 안에서는 그런 따옴표 뒤의 쉼표, 괄호, ` #`가 값을 나누거나 오류를 냅니다(`[say "a, b"]`는 항목 두 개). 전체를 따옴표로 감싸세요
- YAML 파서: `- -`는 중첩 목록이라 이제 오류입니다. 텍스트는 `- "-"`로 쓰세요
- YAML 파서: 첫 문서가 비어 있어도 두 번째 `---`, `...` 뒤의 내용은 다른 문서로 보고 거부합니다. 들여쓴 `---`, `...` 줄은 오류입니다

### 수정

- YAML 파서: 따옴표 없는 문자열 중간의 아포스트로피나 따옴표(`Bob's room # note`) 때문에 주석이 값에 남거나 파싱이 실패하던 문제
- YAML 파서: `{ }` 안에서 콜론이 든 이름(`ticker:btc`)을 따옴표 없이 쓸 수 있음
- YAML 파서: 키와 같은 들여쓰기의 목록을 허용
- YAML 파서: 여러 문서, 블록 스칼라, 앵커, 별칭, 태그는 합쳐지거나 일반 문자열로 읽히지 않고 `unsupported_syntax` 오류가 됨
- 문서: JSON Schema를 `$id` URL에 게시

## [0.2.0] - 2026-12-29

### 추가

- YAML-first 선언적 spec (`src/spec/`)로 소켓 토픽, 재연결, heartbeat, 요청/응답 스키마를 단일 YAML 문서에서 정의
- 종속성 없는 YAML 부분 파서 (`parseTopicSocketYaml`) 스펙 객체를 검증하고 정규화하며 런타임 의존성 없이 작동
- 엄격한 검증기 (`validateTopicSocketSpec`) 토픽 스펙 포괄적인 검사를 통해 미 알려진 키, 타입 검증, 구조적 제약 조건을 시행
- 런타임 빌더 (`createTopicSocketFromSpec`) 검증된 spec 객체로부터 `TopicSocket` 인스턴스를 생성하여 선언적 스펙과 런타이 연결 다리
- TypeScript 코드젠 (`generateTopicSocketTypes`) 조건부 payload/response 타입으로 `TS2536` 수정, `TopicName`, `TopicEventMap`, `TopicRequestMap`, `TopicEventPayload`, `TopicResponsePayload` 타입 및 도우미 함수(`subscribeTopic`, `sendTopic`, `requestTopic`) 생성
- CLI (`typed-topic-socket validate|generate`) YAML 스펙 검증 및 스펙으로부터 TypeScript 타입 생성용
- JSON Schema Draft 2020-12 (`schema/topic-socket.schema.json`) 토픽 스펙에 대한-first-class 스키마 검증 제공
- `./spec` 패키지 export `parseTopicSocketYaml`, `validateTopicSocketSpec`, `createTopicSocketFromSpec`, 및 `generateTopicSocketTypes` 제공

### Changed

- `[Unreleased]` 비교 참조 링크를 `v0.1.4...HEAD`에서 절대 GitHub URL로 업데이트

## [0.1.4] - 2026-12-28

### Fixed

- Heartbeat `ping` 전송 결과가 `'sent'`가 아닐 때 `pongTimer`를 해제하고, `'failed'`일 때는 `heartbeatTimeout`을 기다리지 않고 즉시 `abandon()` 하도록 수정(스킵된 프레임의 오탐 타임아웃 방지).
- React `useTopic`의 `latest` ref에 `enabled`를 포함하고 `isCurrent()`에서 검사해 `enabled: true -> false` 전환 중 `useLayoutEffect`~`useEffect` cleanup 사이 stale 이벤트 전달 레이스 방지.
- `startConnection()` 및 `disconnect()`의 `transport.close()` 예외를 `reportError`로 격리하고, `unsubscribe()`의 `leave` 전송 `'failed'` 시 `active.abandon()` 호출로 `join` 실패 처리와 일관화.
- `onOpen()` flush 롤백 `unshift` 후 `maxQueueSize`를 초과하면 꼬리 초과분을 trim하고 드롭된 `ref`를 `DISCONNECTED`로 reject해 재진입 `onError` 상황에서도 `getQueueSize() <= maxQueueSize` 불변식 보장.
- 이벤트 핸들러 호출 전 `typeof handler === 'function'` 방어 추가.
- `test/redteam.test.ts`에 회귀 테스트 40건 추가(ping 실패/스킵, React `enabled` 전환 레이스, `close()` 예외 격리, `leave` 실패, 재진입 flush 큐 상한, 비함수 핸들러, 프로토타입 키 이벤트명, 비정상 JSON 프레임, 잘못된 숫자 옵션).

### Changed

- `README.md` / `README.ko.md` 옵션 안내에 `onError` 및 `reconnect.shouldReconnect`를 추가하고 백오프 초기화 설명을 안정화 구간/`pong` 기준으로 동기화.
- `CHANGELOG.md` / `CHANGELOG.ko.md`에 누락된 `[0.1.3]` 및 `[0.1.4]` 절대 GitHub compare 링크를 추가하고 `[Unreleased]` 기준을 `v0.1.4...HEAD`로 갱신.

## [0.1.3] - 2026-12-28

### Fixed

- Vue `useTopic`에 SSR 가드(`typeof window === 'undefined'`)를 추가해 서버 렌더링 시 공유 소켓에 구독자가 누수되지 않도록 수정하고, `getCurrentScope()`로 `onScopeDispose(stop)`을 보호해 활성 effect scope 외부에서 경고가 발생하지 않도록 했습니다.
- `test/vue.test.ts`에 SSR 미구독 및 비스코프 경고 없음 회귀 테스트를 추가했습니다.
- npmjs.com 렌더링을 위해 `CHANGELOG.ko.md`의 언어 전환 링크를 절대 GitHub URL로 변경했습니다.

## [0.1.2] - 2026-12-28

### Added

- `typed-topic-socket`을 네이티브 `WebSocket`, `reconnecting-websocket` / `partysocket`, `socket.io-client`와 비교하는 영·한 비교 가이드(`docs/comparison.md`, `docs/comparison.ko.md`) 추가.
- Node 20 `ws` 주입, 인증 실패 루프, React StrictMode, Vue SSR, 송신 큐 오류, heartbeat, 커스텀 프로토콜 어댑터 디버깅을 다루는 영·한 문제 해결 가이드(`docs/troubleshooting.md`, `docs/troubleshooting.ko.md`) 추가.
- 검색 엔진 및 LLM 도구를 위한 `docs/public/robots.txt`와 `docs/public/llms.txt` 추가.

### Changed

- VitePress 내비게이션, 사이드바, GitHub 편집 링크, 홈 히어로 액션에 비교 및 문제 해결 문서 추가.
- `README.md`와 `README.ko.md`의 어댑터 설명과 전체 문서 링크를 `0.1.1` 동작 및 VitePress 사이트와 동기화.

## [0.1.1] - 2026-12-28

### Added

- 연결·전송·송신 오류를 수신하는 `TopicSocketOptions.onError` 콜백 옵션 추가.
- 특정 close 이벤트(예: 인증 실패 코드)에서 재연결을 중단할 수 있는 `ReconnectOptions.shouldReconnect` 콜백 옵션 추가.
- 레드팀 회귀 테스트 스위트(`test/redteam.test.ts`, 37개 테스트) 추가.

### Fixed

- 생성된 모든 transport에 영구 `error` 리스너를 부착해 Node `ws` 환경에서 미처리 `error` 이벤트로 프로세스가 종료되는 문제 해결.
- React `useTopicSocket`에서 Strict Mode 이중 마운트 대응(마운트 카운터 + microtask 지연 해제), `url` 변경 시 소켓 교체, `useTopic` 전환 중 이전 토픽/소켓 메시지 혼입 방지.
- Heartbeat 타임아웃 시 closing handshake 지연을 기다리지 않고 즉시 연결을 정리해 재연결 시작.
- Vue SSR 환경에서 `useTopicSocket`과 `useSocketStatus`의 소켓 및 리스너 누수 방지.
- 32비트 타이머 오버플로(`> 2,147,483,647ms`) 및 0ms busy-loop 설정에 대해 `RangeError` 발생.
- 연결 직후 끊기는 서버에서의 재연결 폭주를 막기 위해 안정 유지 시간(또는 첫 `pong`) 이후에만 백오프 카운터 초기화.
- 오프라인 큐 적재 시점에 프레임을 즉시 인코딩하고, 재진입 오류 상황에서도 `maxQueueSize` 상한을 엄격히 유지하며 flush 송신 실패 시 미전송 프레임 복구.
- Svelte 스토어 구독자 예외를 격리해 나머지 구독자가 정상적으로 값을 수신하도록 개선.
- 상태 리스너 재진입 전환, 핸들러 내부 `disconnect()`, 비정상 커스텀 디코더 반환값, `join` 전송 실패, 이미 닫힌 transport 주입 등 엣지케이스 보강.

## [0.1.0] - 2026-12-28

### Added

- 하나의 연결에서 여러 토픽을 다중화하는 타입 지원 WebSocket 클라이언트 `createTopicSocket`.
- 참조 카운팅 구독: 첫 구독자에서 `join`, 마지막 구독자가 해제되면 `leave` 전송.
- 연결 상태 `idle`, `connecting`, `open`, `reconnecting`, `closed`.
- 지수 백오프와 full jitter를 사용하는 자동 재연결, `online` 이벤트 복구.
- 가득 차면 가장 오래된 프레임을 버리는 크기 제한 FIFO 송신 큐.
- ping/pong heartbeat.
- 타임아웃과 `AbortSignal`을 지원하는 요청/응답, 타입이 있는 `TopicSocketError` 코드.
- 교체 가능한 `ProtocolAdapter`와 기본 JSON 구현.
- React, Vue 3, Svelte 4/5용 어댑터(패키지 하위 경로).
- 타입 선언을 포함한 ESM·CommonJS 빌드, 런타임 의존성 없음.

[Unreleased]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.1.4...v0.2.0
[0.1.4]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/releases/tag/v0.1.0
