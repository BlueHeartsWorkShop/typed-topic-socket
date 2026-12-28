import type { SocketTransport, TopicFrame } from '../src'

type Listener = (event: Event) => void

export class MockWebSocket implements SocketTransport {
  readyState: WebSocket['readyState'] = 0
  readonly sent: unknown[] = []
  closeCode: number | undefined
  closeReason: string | undefined
  private readonly listeners = new Map<string, Set<Listener>>()

  constructor(readonly url: string | URL = 'ws://test.invalid') {}

  send: WebSocket['send'] = (data) => {
    if (this.readyState !== 1) throw new Error('MockWebSocket is not open')
    this.sent.push(data)
  }

  addEventListener: WebSocket['addEventListener'] = (type: string, listener: unknown) => {
    const set = this.listeners.get(type) ?? new Set<Listener>()
    set.add(listener as Listener)
    this.listeners.set(type, set)
  }

  removeEventListener: WebSocket['removeEventListener'] = (type: string, listener: unknown) => {
    this.listeners.get(type)?.delete(listener as Listener)
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0
  }

  /** Sent JSON frames, parsed. */
  get frames(): TopicFrame[] {
    return this.sent.map((data) => JSON.parse(data as string) as TopicFrame)
  }

  open(): void {
    this.readyState = 1
    this.dispatch(new Event('open'))
  }

  /** Strings and non-objects are delivered untouched; objects are JSON encoded. */
  receive(frame: TopicFrame | string): void {
    const data = typeof frame === 'string' ? frame : JSON.stringify(frame)
    this.dispatch(new MessageEvent('message', { data }))
  }

  /** Also used by the client to close; the close event is dispatched synchronously. */
  close(code = 1000, reason = ''): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.closeCode = code
    this.closeReason = reason
    this.dispatch(new CloseEvent('close', { code, reason }))
  }

  error(): void {
    this.dispatch(new Event('error'))
  }

  private dispatch(event: Event): void {
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) listener(event)
  }
}

export function createMockFactory() {
  const sockets: MockWebSocket[] = []
  return {
    sockets,
    createWebSocket(url: string | URL): MockWebSocket {
      const socket = new MockWebSocket(url)
      sockets.push(socket)
      return socket
    },
    get last(): MockWebSocket {
      const socket = sockets.at(-1)
      if (!socket) throw new Error('No MockWebSocket has been created')
      return socket
    },
  }
}
