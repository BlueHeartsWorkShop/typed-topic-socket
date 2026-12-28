# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

[한국어](./CHANGELOG.ko.md)

## [Unreleased]

## [0.1.0] - 2026-12-28

### Added

- Typed WebSocket topic client, `createTopicSocket`, that multiplexes topics over one connection.
- Ref-counted subscriptions: `join` on the first subscriber and `leave` after the last one.
- Connection states `idle`, `connecting`, `open`, `reconnecting`, and `closed`.
- Automatic reconnect with exponential backoff, full jitter, and recovery on the `online` event.
- Bounded outbound FIFO queue that drops the oldest frame on overflow.
- Ping/pong heartbeat.
- Request/reply with timeout and `AbortSignal` support, and typed `TopicSocketError` codes.
- Pluggable `ProtocolAdapter` with a default JSON implementation.
- Adapters for React, Vue 3, and Svelte 4/5 as package subpaths.
- ESM and CommonJS builds with type declarations and no runtime dependencies.

[Unreleased]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/releases/tag/v0.1.0
