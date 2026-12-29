# Frameworks

[한국어](./frameworks.ko.md)

Each adapter is a package subpath, and its framework is an optional peer dependency: React 18+, Vue 3.3+, or Svelte 4+.

## React

```tsx
import { useState } from 'react'
import { useSocketStatus, useTopic, useTopicSocket } from 'typed-topic-socket/react'

type Incoming = { price: { value: number } }

export function Ticker({ symbol }: { symbol: string | null }) {
  const socket = useTopicSocket<Incoming>({ url: 'wss://example.com/socket' })
  const status = useSocketStatus(socket)
  const [price, setPrice] = useState<number>()

  useTopic(socket, symbol && `ticker:${symbol}`, {
    price: ({ value }) => setPrice(value),
  })

  return <p>{status}: {price ?? '-'}</p>
}
```

- `useTopicSocket(options)` creates one socket per component, connects in an effect, and disconnects in a microtask after unmount. When `String(options.url)` changes, it returns a new socket built from the current options and disconnects the old one, discarding its queue. Other option changes are ignored; change the component's `key` to apply them.
- `useSocketStatus(socket)` returns the current status. The server snapshot is `'idle'`.
- `useTopic(socket, topic, handlers, { enabled })` subscribes while the component is mounted. It always calls the latest handlers, so you do not need to memoize them. It resubscribes only when `socket`, `topic`, or `enabled` changes. A `null` or `undefined` topic, or `enabled: false`, skips the subscription.

Create the socket once near the root and pass it down, for example with context, to share one connection.

::: tip Strict Mode
The socket survives Strict Mode's extra effect cycle, so child effects can call `send` or `request` on mount; frames are queued until the socket opens. Because effects run twice in development, such a call is made twice.
:::

## Vue 3

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { useSocketStatus, useTopic, useTopicSocket } from 'typed-topic-socket/vue'

type Incoming = { notice: { message: string } }

const props = defineProps<{ channel: string | null }>()
const socket = useTopicSocket<Incoming>({ url: 'wss://example.com/socket' })
const status = useSocketStatus(socket)
const messages = ref<string[]>([])

useTopic(socket, () => props.channel, {
  notice: ({ message }) => messages.value.push(message),
})
</script>

<template>
  <p>{{ status }}</p>
  <ul>
    <li v-for="(message, index) in messages" :key="index">{{ message }}</li>
  </ul>
</template>
```

Call the composables inside an active effect scope, such as `setup`.

- `useTopicSocket(options)` creates the socket and disconnects when the scope is disposed. In a component it connects on mount; in an effect scope outside a component it connects immediately, in the browser only. Server-side rendering never opens a socket.
- `useSocketStatus(socket)` returns a readonly ref. Without a `window`, it does not subscribe to changes.
- `useTopic(socket, topic, handlers, { enabled })` accepts a value, ref, or getter for `topic` and `enabled`. It resubscribes synchronously when they change. Handlers are captured when the subscription is made.

## Svelte 4 and 5

The adapter returns objects that follow the Svelte store contract. Create the socket yourself and manage its lifetime.

```svelte
<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import { createTopicSocket } from 'typed-topic-socket'
  import { createStatusStore, createTopicStore } from 'typed-topic-socket/svelte'

  type Incoming = { sample: { percent: number } }

  const socket = createTopicSocket<Incoming>({ url: 'wss://example.com/socket' })
  const status = createStatusStore(socket)
  const latest = createTopicStore(socket, 'metrics:cpu', 'sample', { percent: 0 })
  const history = createTopicStore(
    socket,
    'metrics:cpu',
    'sample',
    [] as number[],
    (values, { percent }) => [...values, percent].slice(-20),
  )

  onMount(() => socket.connect())
  onDestroy(() => socket.disconnect())
</script>

<p>{$status}: {$latest.percent}% ({$history.length} samples)</p>
```

- `createStatusStore(socket)` emits the current status on subscribe, then each change.
- `createTopicStore(socket, topic, event, initialValue)` holds the latest payload of one event.
- `createTopicStore(socket, topic, event, initialValue, reducer)` accumulates state from payloads.

A topic store joins its topic when the first reader subscribes and releases it after the last one leaves. It keeps its last value in between. The topic is fixed; create a new store for a different topic.

## Using a YAML spec

You can share a single YAML spec across React, Vue 3, and Svelte by either compiling at runtime or generating typed helpers with the CLI:

```sh
npx typed-topic-socket generate ./topic-socket.yaml -o ./src/socket.generated.ts
```

```ts
import { createTopicSocketFromSpec, parseTopicSocketYaml } from 'typed-topic-socket/spec'
import { subscribeTopic } from './socket.generated'

const spec = parseTopicSocketYaml(yamlSource)
const socket = createTopicSocketFromSpec(spec)

// Pass `socket` to React context, Vue provide/inject, or Svelte stores:
const unsubscribe = subscribeTopic(socket, 'ticker', {
  price: ({ value }) => console.log(value),
})
```

See the [YAML Spec guide](./yaml-spec.md) for the full schema and CLI reference.
