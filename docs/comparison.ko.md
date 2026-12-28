# 비교

[English](./comparison.md)

`typed-topic-socket`은 단순 WebSocket 래퍼와 풀스택 실시간 프레임워크 사이에 위치합니다. 서버 프로토콜에 종속되지 않고 런타임 의존성 0을 유지하면서도, 애플리케이션마다 반복 구현하게 되는 연결 상태 머신·토픽 참조 카운팅·UI 프레임워크 생명주기 통합을 제공합니다.

## 기능 비교

| 기능 | `typed-topic-socket` | 네이티브 `WebSocket` | `reconnecting-websocket` / `partysocket` | `socket.io-client` |
| --- | --- | --- | --- | --- |
| 런타임 의존성 | **0** | 0 | 0 | 다수 (`engine.io-client`, 파서 등) |
| 서버 프로토콜 요구 사항 | 모든 WebSocket 서버 (`ProtocolAdapter`) | 모든 WebSocket 서버 | 모든 WebSocket 서버 | Socket.IO 서버 필수 |
| 송수신 이벤트 타입 추론 | 기본 제네릭 지원 | 직접 구현 | 직접 구현 | 기본 제네릭 지원 |
| 참조 카운팅 토픽 다중화 (`join`/`leave`) | 내장 | 직접 구현 | 직접 구현 | 서버 룸 중심 (클라이언트 직접 관리) |
| 재연결 시 활성 토픽 자동 재구독 | 내장 | 직접 구현 | 직접 구현 | 직접 구현 |
| 지수 백오프 + full jitter + `online` 복구 | 내장 | 직접 구현 | 내장 | 내장 |
| Half-open 감지 (heartbeat ping/pong) | 내장 | 직접 구현 | 직접 구현 | 내장 |
| 요청/응답 Promise + 타임아웃 + `AbortSignal` | 내장 | 직접 구현 | 직접 구현 | Ack 콜백 / `timeout()` |
| 크기 제한 오프라인 FIFO 큐 | 내장 (`maxQueueSize`) | 직접 구현 | 단순 버퍼링 | 내장 |
| React / Vue 3 / Svelte 4·5 어댑터 | 내장 서브패스 (StrictMode·SSR 안전) | 직접 구현 | 직접 구현 | 직접 구현 |
| HTTP long-polling 폴백 | 미지원 (WebSocket 전용) | 미지원 | 미지원 | 지원 |

## `typed-topic-socket`이 잘 맞는 경우

- 여러 UI 컴포넌트가 하나의 WebSocket 연결을 공유하며 `ticker:btc`, `notifications`, `doc:1` 같은 토픽을 독립적으로 구독·해제하는 경우.
- 백엔드를 특정 실시간 서버 프레임워크에 묶지 않으면서도 엄격한 TypeScript 이벤트 타입 추론이 필요한 경우.
- 지수 백오프 + full jitter, 연결 안정 구간 이후 백오프 초기화, 인증 실패 close 코드에서의 재연결 중단(`shouldReconnect`), half-open 즉시 복구 등 예측 가능한 복구 동작이 필요한 경우.
- React, Vue 3, Svelte 또는 순수 TypeScript 환경에서 런타임 의존성 없이 가볍게 쓰고 싶은 경우.

## 다른 도구가 더 적합한 경우

- **HTTP long-polling 폴백**이 필수이거나 이미 Socket.IO 서버를 운영 중이라면 **`socket.io-client`**가 적합합니다.
- 토픽 다중화나 요청/응답 없이 단일 바이너리 스트림(오디오·비디오 등)만 주고받는다면 **네이티브 `WebSocket`**이 더 단순합니다.
- `WebSocket` API와 동일한 인터페이스의 자동 재연결만 필요하고 프레이밍과 구독 관리를 직접 제어하고 싶다면 **`reconnecting-websocket`이나 `partysocket`**이 적합합니다.
