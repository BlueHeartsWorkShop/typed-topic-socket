# 프레임워크

[English](./frameworks.md)

각 어댑터는 패키지 하위 경로이며, 프레임워크는 선택적 peer dependency입니다(React 18+, Vue 3.3+, Svelte 4+).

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

- `useTopicSocket(options)`는 컴포넌트마다 소켓 하나를 만들고 effect에서 연결하며, unmount 후 microtask에서 해제합니다. `String(options.url)`이 바뀌면 현재 옵션으로 만든 새 소켓을 반환하고 이전 소켓은 큐를 버린 채 해제합니다. 그 밖의 옵션 변경은 무시되므로 적용하려면 컴포넌트의 `key`를 바꾸세요.
- `useSocketStatus(socket)`는 현재 상태를 반환합니다. 서버 스냅샷은 `'idle'`입니다.
- `useTopic(socket, topic, handlers, { enabled })`는 마운트된 동안 구독합니다. 항상 최신 핸들러를 호출하므로 메모이제이션이 필요 없습니다. `socket`, `topic`, `enabled`가 바뀔 때만 다시 구독합니다. 토픽이 `null`·`undefined`이거나 `enabled: false`이면 구독하지 않습니다.

연결 하나를 공유하려면 루트 근처에서 소켓을 만들고 context 등으로 전달하세요.

::: tip Strict Mode
소켓은 Strict Mode의 추가 effect 주기에도 유지되므로 자식 effect에서 마운트 시 `send`·`request`를 호출할 수 있습니다. 프레임은 소켓이 열릴 때까지 큐에 보관됩니다. 개발 모드에서는 effect가 두 번 실행되므로 이 호출도 두 번 일어납니다.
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

`setup`처럼 활성 effect scope 안에서 호출하세요.

- `useTopicSocket(options)`는 소켓을 만들고 scope가 해제되면 연결을 끊습니다. 컴포넌트에서는 마운트 시 연결하고, 컴포넌트 밖 effect scope에서는 브라우저에 한해 즉시 연결합니다. SSR에서는 소켓을 열지 않습니다.
- `useSocketStatus(socket)`는 읽기 전용 ref를 반환합니다. `window`가 없으면 변경을 구독하지 않습니다.
- `useTopic(socket, topic, handlers, { enabled })`의 `topic`과 `enabled`에는 값, ref, getter를 전달할 수 있습니다. 값이 바뀌면 동기적으로 다시 구독합니다. 핸들러는 구독 시점의 것을 사용합니다.

## Svelte 4·5

어댑터는 Svelte store 규약을 따르는 객체를 반환합니다. 소켓은 직접 만들고 수명을 관리합니다.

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

- `createStatusStore(socket)`는 구독 시 현재 상태를, 이후에는 변경을 전달합니다.
- `createTopicStore(socket, topic, event, initialValue)`는 이벤트의 최신 payload를 담습니다.
- `createTopicStore(socket, topic, event, initialValue, reducer)`는 payload로 상태를 누적합니다.

토픽 store는 첫 구독자가 생기면 토픽에 참여하고 마지막 구독자가 사라지면 해제합니다. 그 사이에도 마지막 값을 유지합니다. 토픽은 고정되므로 다른 토픽에는 새 store를 만드세요.

## YAML 스펙과 함께 쓰기

하나의 YAML 스펙을 런타임에서 컴파일하거나 CLI로 타입 헬퍼를 생성해 React, Vue 3, Svelte에서 공통으로 사용할 수 있습니다.

```sh
npx typed-topic-socket generate ./topic-socket.yaml -o ./src/socket.generated.ts
```

```ts
import { createTopicSocketFromSpec, parseTopicSocketYaml } from 'typed-topic-socket/spec'
import { subscribeTopic } from './socket.generated'

const spec = parseTopicSocketYaml(yamlSource)
const socket = createTopicSocketFromSpec(spec)

// `socket`을 React context, Vue provide/inject, Svelte store에 전달합니다.
const unsubscribe = subscribeTopic(socket, 'ticker', {
  price: ({ value }) => console.log(value),
})
```

전체 스키마와 CLI 레퍼런스는 [YAML 스펙 가이드](./yaml-spec.ko.md)를 참고하세요.
