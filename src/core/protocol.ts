import { TopicSocketError } from './types'
import type { ProtocolAdapter, TopicFrame } from './types'

function invalidFrame(): never {
  throw new TopicSocketError('PROTOCOL_ERROR', 'Invalid JSON frame')
}

export const defaultJsonProtocolAdapter: ProtocolAdapter = {
  encode(frame) {
    try {
      return JSON.stringify(frame)
    } catch (cause) {
      throw new TopicSocketError('PROTOCOL_ERROR', 'Could not encode JSON frame', { cause })
    }
  },

  decode(data): TopicFrame {
    if (typeof data !== 'string') {
      throw new TopicSocketError('PROTOCOL_ERROR', 'Expected a JSON text frame')
    }

    let value: unknown
    try {
      value = JSON.parse(data)
    } catch (cause) {
      throw new TopicSocketError('PROTOCOL_ERROR', 'Could not parse JSON frame', { cause })
    }

    if (typeof value !== 'object' || value === null || Array.isArray(value)) invalidFrame()
    const { type, topic, event, payload, ref, ok, error } = value as Record<string, unknown>
    switch (type) {
      case 'join':
      case 'leave':
        if (typeof topic === 'string') return { type, topic }
        break
      case 'event':
        if (typeof topic === 'string' && typeof event === 'string') {
          if (ref === undefined) return { type, topic, event, payload }
          if (typeof ref === 'string') return { type, topic, event, payload, ref }
        }
        break
      case 'ping':
      case 'pong':
        return { type }
      case 'reply':
        if (typeof ref === 'string') {
          if (ok === true) return { type, ref, ok, payload }
          if (ok === false) return { type, ref, ok, error }
        }
        break
    }

    return invalidFrame()
  },
}
