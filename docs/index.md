---
layout: home
title: Typed WebSocket topics
titleTemplate: typed-topic-socket

hero:
  name: typed-topic-socket
  text: Typed topics over one WebSocket
  tagline: Ref-counted subscriptions, automatic reconnect, and request/reply with no runtime dependencies.
  actions:
    - theme: brand
      text: Get started
      link: /guide
    - theme: alt
      text: YAML Spec
      link: /yaml-spec
    - theme: alt
      text: Comparison
      link: /comparison
    - theme: alt
      text: API reference
      link: /api
    - theme: alt
      text: GitHub
      link: https://github.com/BlueHeartsWorkShop/typed-topic-socket

features:
  - title: Declarative YAML Spec
    details: Define topics, events, requests, reconnect, and heartbeat once in YAML, then validate, compile, or generate TypeScript helpers with zero extra dependencies.
    link: /yaml-spec
  - title: Typed events
    details: Describe incoming and outgoing events once and get checked handlers and payloads.
  - title: Ref-counted topics
    details: The first subscriber joins a topic and the last one leaves it.
  - title: Resilient connection
    details: Exponential backoff with full jitter, online recovery, and a ping/pong heartbeat.
  - title: Bounded queue and requests
    details: A FIFO outbound queue, plus request/reply with timeouts and AbortSignal.
  - title: Framework adapters
    details: React hooks, Vue 3 composables, and Svelte 4/5 stores.
  - title: Pluggable protocol
    details: A small JSON protocol by default. Replace it with your own ProtocolAdapter.
---

## Declarative YAML quick start

```yaml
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
```

```sh
npx typed-topic-socket validate ./topic-socket.yaml
npx typed-topic-socket generate ./topic-socket.yaml -o ./src/socket.generated.ts
```

[Read the YAML Spec guide](./yaml-spec.md) · [Frameworks](./frameworks.md)
