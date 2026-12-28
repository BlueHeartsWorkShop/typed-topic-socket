# typed-topic-socket

WebSocket 연결 하나에서 여러 토픽을 구독하는 TypeScript 클라이언트입니다. 코어의 런타임 의존성은 없으며 React, Vue 3, Svelte 어댑터를 별도 경로에서 가져올 수 있습니다.

```sh
pnpm add typed-topic-socket
```

```ts
import { createTopicSocket } from 'typed-topic-socket'

type Incoming = { updated: { revision: number } }
type Outgoing = { snapshot: { includeContent: boolean } }

const socket = createTopicSocket<Incoming, Outgoing>({
  url: 'wss://example.com/socket',
})

const unsubscribe = socket.subscribe('doc:1', {
  updated: ({ revision }) => console.log(revision),
})

socket.connect()
const snapshot = await socket.request('doc:1', 'snapshot', { includeContent: true })

unsubscribe()
socket.disconnect()
```

첫 구독자가 토픽에 참여하면 `join`을 보내고 마지막 구독이 끝나면 `leave`를 보냅니다. 연결이 열리면 활성 토픽에 다시 참여한 뒤 대기 중인 프레임을 순서대로 전송합니다. 기본 큐 크기는 100이며 가득 차면 가장 오래된 프레임을 제거합니다. 이때 제거된 요청은 `DISCONNECTED`로 거부됩니다.

응답이 필요 없는 이벤트는 `send(topic, event, payload)`로 보냅니다. `request(topic, event, payload, options?)`의 응답 값은 `unknown`이므로 사용 전에 검증하세요. 기본 타임아웃은 호출 시점부터 10초입니다. `subscribe`와 `request`는 옵션으로 `AbortSignal`을 받습니다. 이미 전송한 요청은 연결이 닫히면 거부됩니다. 아직 전송하지 않은 요청은 타임아웃이나 취소가 발생하지 않으면 자동 재연결 후 전송됩니다. `disconnect()`는 큐를 비우고 모든 대기 요청을 거부합니다.

`getStatus()`로 현재 상태를 읽고 `onStatusChange(listener)`로 이후 변경을 구독합니다. `getActiveTopics()`, `getSubscriberCount(topic)`, `getQueueSize()`로 구독과 대기열을 확인할 수 있습니다.

기본 재연결은 500ms에서 시작해 최대 30초까지 증가하는 지수 백오프와 full jitter를 사용합니다. `online` 이벤트가 발생하면 현재 지연을 건너뜁니다. 기본 heartbeat는 25초마다 `ping`을 보내며 `pong` 응답 제한은 10초입니다. `reconnect` 또는 `heartbeat`를 `false`로 설정해 각 기능을 끌 수 있습니다. 재연결 횟수는 기본적으로 제한이 없습니다. `reconnect.maxAttempts`를 지정하면 연속 실패가 그 횟수에 도달한 뒤 상태가 `closed`가 되고, 큐를 비우며 대기 요청은 `DISCONNECTED`로 거부됩니다. 연결에 성공하면 횟수는 초기화됩니다. JSON 프레임 구조와 전체 옵션은 [영문 README](./README.md)에서 확인할 수 있습니다.

## 어댑터

- **React** (`typed-topic-socket/react`)는 `useTopicSocket`, `useSocketStatus`, `useTopic`을 제공합니다. 컴포넌트가 유지되는 동안 소켓은 처음 전달한 옵션을 사용하고, 토픽 구독은 최신 핸들러를 호출합니다.
- **Vue 3** (`typed-topic-socket/vue`)는 같은 이름의 composable을 제공합니다. 활성 effect scope에서 호출하세요. 상태는 읽기 전용 ref이고, 토픽과 `enabled`는 값, ref, getter로 전달할 수 있습니다.
- **Svelte 4·5** (`typed-topic-socket/svelte`)는 `createStatusStore`와 `createTopicStore(socket, topic, event, initialValue, reducer?)`를 제공합니다. 토픽 store는 구독자가 있는 동안 소켓 토픽을 구독합니다. reducer를 생략하면 수신한 payload가 store 값이 됩니다.

React와 Vue의 `useTopic`에서 토픽을 `null`이나 `undefined`로 전달하거나 `enabled`를 `false`로 설정하면 구독을 건너뜁니다.

[MIT 라이선스](./LICENSE)
