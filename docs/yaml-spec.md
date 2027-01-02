# Declarative YAML Spec

[한국어](./yaml-spec.ko.md)

`typed-topic-socket` ships a zero-dependency YAML spec toolchain under `typed-topic-socket/spec` and a `typed-topic-socket` CLI. Define your topics, events, requests, reconnect, and heartbeat policies once in YAML, then validate, compile at runtime, or generate strict TypeScript helpers.

::: tip No external YAML parser needed
`parseTopicSocketYaml` is built in with zero runtime dependencies.
:::

## Quick example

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
    description: Realtime chat room events and actions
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

## Supported YAML

The built-in parser reads a subset of YAML:

- Supported: block mappings and sequences, single-line `{ }` and `[ ]` collections, single- and double-quoted strings, `#` comments, and `null`, boolean, and number scalars.
- Rejected: block scalars (`|`, `>`), anchors, aliases, tags, nested lists on one line (`- - a`), multiple documents, tab indentation, and collections or strings that span several lines.

Quote a string that starts with `|`, `>`, `&`, `*`, or `!`, and a key that starts with `&`, `*`, or `!`.

## CLI workflow

The package exposes the `typed-topic-socket` binary:

```sh
# Validate a YAML spec file
npx typed-topic-socket validate ./topic-socket.yaml

# Generate TypeScript types and typed helpers to stdout
npx typed-topic-socket generate ./topic-socket.yaml

# Write generated output to a file (-o or --output)
npx typed-topic-socket generate ./topic-socket.yaml -o ./src/socket.generated.ts
```

When validation fails, the CLI prints each issue (`path`, `code`, `message`) and exits with code `1`.

## Programmatic API (`typed-topic-socket/spec`)

All spec helpers are exported from the `typed-topic-socket/spec` subpath:

```ts
import {
  TopicSocketSpecError,
  createTopicSocketFromSpec,
  generateTopicSocketTypes,
  parseTopicSocketYaml,
  validateTopicSocketSpec,
} from 'typed-topic-socket/spec'
```

### Parse and validate

`parseTopicSocketYaml(yaml: string): TopicSocketSpec` parses a YAML string and runs `validateTopicSocketSpec`. Both throw `TopicSocketSpecError` with a readonly `issues: readonly SpecValidationIssue[]` array (`{ path, code, message }`) on failure.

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
  // If you already have an object (e.g. from JSON), validate it directly:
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

### Compile at runtime

`createTopicSocketFromSpec<TIncoming, TOutgoing>(spec, overrides?)` validates `spec` and returns a configured `TopicSocket<TIncoming, TOutgoing>`.

If `url` is omitted from the YAML spec, pass it via `overrides.url` (otherwise `TopicSocketSpecError` is thrown with code `missing_url`). Runtime callbacks and adapters can also be bound via `TopicSocketSpecBindings`:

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

### Generate TypeScript code

`generateTopicSocketTypes(spec: TopicSocketSpec): string` validates the spec and returns a self-contained TypeScript module exporting:

- `TopicName` — union of topic names
- `TopicEventMap` and `TopicRequestMap` — per-topic event and request/response maps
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

## Schema reference

The JSON Schema is published with the package at `schema/topic-socket.schema.json`:

- `$id`: `https://blueheartsworkshop.github.io/typed-topic-socket/topic-socket.schema.json`
- Draft: JSON Schema `2020-12`
- `additionalProperties: false`

### Top-level fields

| Field | Required | Type | Description |
| --- | --- | --- | --- |
| `topics` | Yes | `Record<string, TopicSpec>` | Map of topic names (at least 1 topic). |
| `version` | No | `1` | Spec format version. |
| `url` | No | `string` (minLength 1) | WebSocket endpoint URL (can be supplied via `overrides.url` at runtime). |
| `reconnect` | No | `false \| ReconnectSpec` | `false` disables reconnect; otherwise `{ initialDelayMs?, maxDelayMs?, maxAttempts? }`. |
| `heartbeat` | No | `false \| HeartbeatSpec` | `false` disables heartbeat; otherwise `{ intervalMs?, timeoutMs? }`. |
| `maxQueueSize` | No | integer (`>= 0`) | Maximum outbound queue size while disconnected. |
| `requestTimeoutMs` | No | integer (`>= 0`) | Default timeout in milliseconds for `request()`. |

### Topic entry (`TopicSpec`)

| Field | Type | Description |
| --- | --- | --- |
| `description` | `string` | Optional human-readable description. |
| `events` | `Record<string, FieldTypeSpec>` | Event name to payload schema. |
| `requests` | `Record<string, TopicRequestSpec>` | Request name to `{ request?: FieldTypeSpec, response?: FieldTypeSpec }`. |

### Field types (`FieldTypeSpec`)

- **Primitives**: `'string'`, `'number'`, `'boolean'`, `'unknown'`, `'null'`
- **Optional primitives**: `'string?'`, `'number?'`, `'boolean?'`, `'unknown?'`, `'null?'` (rendered as `<type> | undefined`)
- **Object**: `{ type: 'object', properties?: Record<string, FieldTypeSpec>, required?: string[] }` (empty `properties` renders as `Record<string, unknown>`)
- **Array**: `{ type: 'array', items?: FieldTypeSpec }` (missing `items` defaults to `unknown`)
- **Enum**: `{ type: 'enum', values: (string | number | boolean)[] }` (empty `values` renders as `never`)

### Security notes

Keys named `__proto__`, `constructor`, or `prototype` are rejected in both the parser and validator to prevent prototype pollution. Tab indentation is also rejected by the YAML parser.

[Guide](./guide.md) · [Frameworks](./frameworks.md) · [API reference](./api.md)
