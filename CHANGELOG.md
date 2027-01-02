# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

[한국어](https://github.com/BlueHeartsWorkShop/typed-topic-socket/blob/main/CHANGELOG.ko.md)

## [Unreleased]

### Changed (breaking)

- YAML parser: unquoted values starting with `|`, `>`, `&`, `*`, or `!` are now errors instead of strings (for example `>=` or `!important`); quote them
- YAML parser: plain keys starting with `&`, `*`, or `!` and nested lists written on one line (`- - a`) are now errors; quote them to use them as text
- YAML parser: ` #` after a quote inside unquoted text now starts a comment, so `say "hi # there"` reads as `say "hi`; quote the whole value to keep it
- YAML parser: multiple documents are now an error instead of being merged
- YAML parser: inside `{ }`, a colon followed by a space now separates key and value, so `{description:re: x}` is an unknown key; add a space after the first colon
- YAML parser: a quote inside unquoted text no longer protects what follows it. A list item such as `- Use one of, "type: topic"` now reads as a mapping, and inside `{ }` or `[ ]` a comma, bracket, or ` #` after such a quote splits or breaks the value (`[say "a, b"]` is two items). Quote the whole value to keep it
- YAML parser: `- -` is a nested list and is now an error; write `- "-"` for the text
- YAML parser: content after `...`, or after a second `---`, is now an error even when no document came before it, and an indented `---` or `...` line is an error

### Fixed

- YAML parser: an apostrophe or quote inside unquoted text (`Bob's room # note`) no longer keeps the comment or fails to parse
- YAML parser: unquoted names containing colons (`ticker:btc`) now work inside `{ }` collections
- YAML parser: lists at the same indentation as their key are accepted
- YAML parser: multiple documents, block scalars, anchors, aliases, and tags now fail with `unsupported_syntax` instead of being merged or read as plain text
- Docs: the JSON Schema is now published at its `$id` URL

## [0.2.0] - 2026-12-29

### Added

- YAML-first declarative spec (`src/spec/`) for defining socket topics, reconnect, heartbeat, and request/response schemas in a single YAML document
- Zero-dependency YAML subset parser (`parseTopicSocketYaml`) that validates and normalizes spec objects without external runtime dependencies
- Strict validator (`validateTopicSocketSpec`) that enforces the topic socket specification with comprehensive checks for unknown keys, type validation, and structural constraints
- Runtime builder (`createTopicSocketFromSpec`) that constructs a `TopicSocket` instance from a validated spec object, bridging the gap between declarative specs and runtime connections
- TypeScript codegen (`generateTopicSocketTypes`) with conditional payload/response types fixing `TS2536`, generating `TopicName`, `TopicEventMap`, `TopicRequestMap`, `TopicEventPayload`, `TopicResponsePayload` types, and helper functions (`subscribeTopic`, `sendTopic`, `requestTopic`)
- CLI (`typed-topic-socket validate|generate`) for validating YAML specs and generating TypeScript types from specs
- JSON Schema Draft 2020-12 (`schema/topic-socket.schema.json`) providing first-class schema validation for topic socket specs
- `./spec` package export providing `parseTopicSocketYaml`, `validateTopicSocketSpec`, `createTopicSocketFromSpec`, and `generateTopicSocketTypes`

### Changed

- Updated `[Unreleased]` compare reference link to use `v0.1.4...HEAD` with absolute GitHub URL

## [0.1.4] - 2026-12-28

### Fixed

- Clear `pongTimer` when heartbeat `ping` is not `'sent'`, and immediately `abandon()` when sending `ping` returns `'failed'` instead of waiting for `heartbeatTimeout` (or falsely timing out healthy connections on skipped frames).
- Track `enabled` in React `useTopic` ref and check `latest.current.enabled` in `isCurrent()` to prevent stale event delivery between `useLayoutEffect` and `useEffect` cleanup on `enabled: true -> false`.
- Isolate `transport.close()` exceptions in `startConnection()` and `disconnect()` through `reportError`, and call `active.abandon()` when `unsubscribe()` fails to send `leave`.
- Trim overflow entries from the tail (and reject their pending `ref` with `DISCONNECTED`) after flush rollback `unshift` so `getQueueSize() <= maxQueueSize` holds under re-entrant `onError` enqueueing.
- Guard event handler dispatch with `typeof handler === 'function'`.
- Added 40 red-team regression tests in `test/redteam.test.ts` covering heartbeat ping failures/skips, React `enabled` transition race, `close()` isolation, `leave` failure, re-entrant flush queue bounds, non-function handlers, prototype-key event names, malformed JSON frames, and invalid numeric options.

### Changed

- Added `onError` and `reconnect.shouldReconnect` to `README.md` / `README.ko.md` and aligned backoff-reset documentation with the stability window / `pong` behavior.
- Added the missing `[0.1.3]` compare reference link and updated `[Unreleased]` to compare from `v0.1.4...HEAD` using absolute GitHub URLs.

## [0.1.3] - 2026-12-28

### Fixed

- Guarded Vue `useTopic` against SSR (`typeof window === 'undefined'`) so server renders never leak subscribers into a shared socket, and guarded `onScopeDispose(stop)` with `getCurrentScope()` to prevent Vue warnings outside an active effect scope.
- Added regression tests in `test/vue.test.ts` for SSR no-subscribe and unscoped no-warn behavior.
- Converted language-switch link in `CHANGELOG.md` to an absolute GitHub URL for npmjs.com rendering.

## [0.1.2] - 2026-12-28

### Added

- Bilingual comparison guide (`docs/comparison.md`, `docs/comparison.ko.md`) contrasting `typed-topic-socket` with native `WebSocket`, `reconnecting-websocket` / `partysocket`, and `socket.io-client`.
- Bilingual troubleshooting guide (`docs/troubleshooting.md`, `docs/troubleshooting.ko.md`) covering Node 20 `ws` injection, auth rejection loops, React StrictMode, Vue SSR, outbound queue errors, heartbeats, and custom protocol adapters.
- `docs/public/robots.txt` and `docs/public/llms.txt` for search engines and LLM tooling.

### Changed

- Updated VitePress navigation, sidebar, GitHub edit links, and home hero actions to expose the comparison and troubleshooting guides.
- Synchronized `README.md` and `README.ko.md` adapter summaries and documentation links with the `0.1.1` behavior and full VitePress site.

## [0.1.1] - 2026-12-28

### Added

- `onError` callback option on `TopicSocketOptions` for connection, transport, and send failures.
- `shouldReconnect` callback option on `ReconnectOptions` to stop reconnecting on specific close events (e.g. auth rejection codes).
- Red-team regression test suite (`test/redteam.test.ts`, 37 tests).

### Fixed

- Always attach a persistent `error` listener on created transports so Node `ws` instances never crash with uncaught `error` events.
- Defer `disconnect()` in React `useTopicSocket` via a mount-counted microtask for React Strict Mode compatibility, recreate the socket when `url` changes, and guard `useTopic` forwarding against stale topic/socket transitions.
- Immediately transition half-open connections to reconnect on heartbeat timeout instead of waiting on a stalled closing handshake.
- Prevent Vue SSR socket/listener leaks in `useTopicSocket` and `useSocketStatus`.
- Reject 32-bit timer overflow (`> 2,147,483,647ms`) and zero-delay busy-loop timer options with `RangeError`.
- Delay backoff reset until a short stability window (or first `pong`) to prevent open-then-close reconnect storms.
- Eagerly encode outbound frames at enqueue time, enforce `maxQueueSize` strictly under re-entrant errors, and restore unsent frames on flush send failure.
- Isolate throwing Svelte store subscribers so remaining subscribers still receive updates.
- Harden re-entrant status transitions, handler-triggered disconnects, malformed custom decoder outputs, failed `join` control frames, and pre-closed injected transports.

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

[Unreleased]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.1.4...v0.2.0
[0.1.4]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/BlueHeartsWorkShop/typed-topic-socket/releases/tag/v0.1.0
