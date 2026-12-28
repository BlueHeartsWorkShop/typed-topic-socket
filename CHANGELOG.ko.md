# 변경 이력

이 프로젝트의 주요 변경 사항을 기록합니다.

형식은 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/)를 따르며, 버전은 [유의적 버전](https://semver.org/lang/ko/spec/v2.0.0.html)을 사용합니다.

[English](./CHANGELOG.md)

## [Unreleased]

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

[Unreleased]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/releases/tag/v0.1.0
