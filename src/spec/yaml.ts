import { TopicSocketSpecError } from './types'
import type { SpecValidationIssue, TopicSocketSpec } from './types'
import { validateTopicSocketSpec } from './validator'

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const NUMBER_PATTERN = /^[+-]?(?:(?:\d+\.?\d*)|(?:\.\d+))(?:[eE][+-]?\d+)?$/

interface Line {
  indent: number
  content: string
  line: number
}

type ParseObject = Record<string, unknown>

function fail(code: string, message: string, line?: number): never {
  const issue: SpecValidationIssue = {
    path: '$',
    code,
    message: line === undefined ? message : `Line ${line}: ${message}`,
  }
  throw new TopicSocketSpecError('Invalid topic socket spec', [issue])
}

function setOwn(target: ParseObject, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

/**
 * A quote only opens a quoted scalar where a value or key can start.
 * Elsewhere it is part of a plain scalar, as in `Bob's room` or `Hello, 'twas`.
 * `[`, `{` and `,` only start a new value inside a flow collection.
 */
function opensQuote(input: string, index: number, inFlow: boolean): boolean {
  const before = input.slice(0, index).trimEnd()
  if (before === '') return true
  if (inFlow) return /[:[{,]$/.test(before)
  const node = input.slice(0, index).replace(/^\s*(?:-\s+)*/, '')
  if (node === '') return true
  if (!/:\s+$/.test(node)) return false
  const key = node.trimEnd().slice(0, -1)
  return /^["']/.test(key) || !/:\s/.test(key)
}

function stripComment(line: string): string {
  let quote: "'" | '"' | null = null
  let flow = 0
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!
    if (quote === '"') {
      if (char === '\\') {
        index += 1
      } else if (char === '"') {
        quote = null
      }
      continue
    }
    if (quote === "'") {
      if (char === "'") {
        if (line[index + 1] === "'") index += 1
        else quote = null
      }
      continue
    }
    if ((char === "'" || char === '"') && opensQuote(line, index, flow > 0)) {
      quote = char
      continue
    }
    // A bracket opens a flow collection only where a value can start.
    if ((char === '[' || char === '{') && opensQuote(line, index, flow > 0)) flow += 1
    else if ((char === ']' || char === '}') && flow > 0) flow -= 1
    if (char === '#' && (index === 0 || /\s/.test(line[index - 1]!))) {
      return line.slice(0, index)
    }
  }
  return line
}

function preprocess(yaml: string): Line[] {
  const lines: Line[] = []
  const rawLines = yaml.replace(/^\uFEFF/, '').split(/\r?\n/)
  let documentStarted = false
  let documentEnded = false
  for (let index = 0; index < rawLines.length; index += 1) {
    const lineNo = index + 1
    const withoutComment = stripComment(rawLines[index]!)
    const trimmed = withoutComment.trim()
    if (trimmed === '') continue
    // Markers count only at the start of a line; an indented one is ordinary content.
    const marker = withoutComment.trimEnd()
    if (marker === '---' || marker === '...') {
      // Nothing may follow `...`, or a second `---`, even when the first document is empty.
      if (marker === '...' || lines.length > 0 || documentStarted) documentEnded = true
      documentStarted = true
      continue
    }
    if (documentEnded) fail('unsupported_syntax', 'Multiple YAML documents are not supported', lineNo)
    let indent = 0
    while (indent < withoutComment.length && withoutComment[indent] === ' ') indent += 1
    if (withoutComment[indent] === '\t') {
      fail('invalid_indentation', 'Tabs are not supported for indentation', lineNo)
    }
    const content = withoutComment.slice(indent).trimEnd()
    if (content === '') continue
    lines.push({ indent, content, line: lineNo })
  }
  return lines
}

function isSequenceItem(content: string): boolean {
  return content === '-' || content.startsWith('- ')
}

function findColon(input: string, requireSpaceAfter: boolean, inFlow = false): number {
  let quote: "'" | '"' | null = null
  let depth = 0
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!
    if (quote === '"') {
      if (char === '\\') {
        index += 1
      } else if (char === '"') {
        quote = null
      }
      continue
    }
    if (quote === "'") {
      if (char === "'") {
        if (input[index + 1] === "'") index += 1
        else quote = null
      }
      continue
    }
    if ((char === "'" || char === '"') && opensQuote(input, index, inFlow || depth > 0)) {
      quote = char
      continue
    }
    if (char === '[' || char === '{') {
      depth += 1
      continue
    }
    if (char === ']' || char === '}') {
      if (depth > 0) depth -= 1
      continue
    }
    if (char === ':' && depth === 0) {
      if (!requireSpaceAfter) return index
      const next = input[index + 1]
      if (next === undefined || /\s/.test(next)) return index
    }
  }
  return -1
}

function splitTopLevel(input: string, delimiter: string, lineNo: number): string[] {
  const parts: string[] = []
  let start = 0
  let quote: "'" | '"' | null = null
  let depth = 0
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!
    if (quote === '"') {
      if (char === '\\') {
        index += 1
      } else if (char === '"') {
        quote = null
      }
      continue
    }
    if (quote === "'") {
      if (char === "'") {
        if (input[index + 1] === "'") index += 1
        else quote = null
      }
      continue
    }
    if ((char === "'" || char === '"') && opensQuote(input, index, true)) {
      quote = char
      continue
    }
    if (char === '[' || char === '{') {
      depth += 1
      continue
    }
    if (char === ']' || char === '}') {
      if (depth === 0) fail('invalid_syntax', `Unexpected "${char}"`, lineNo)
      depth -= 1
      continue
    }
    if (char === delimiter && depth === 0) {
      parts.push(input.slice(start, index))
      start = index + 1
    }
  }
  if (quote !== null) fail('invalid_syntax', 'Unterminated quoted string', lineNo)
  if (depth !== 0) fail('invalid_syntax', 'Unterminated flow collection', lineNo)
  parts.push(input.slice(start))
  return parts
}

function parseSingleQuoted(raw: string, lineNo: number): string {
  let result = ''
  for (let index = 1; index < raw.length; index += 1) {
    const char = raw[index]!
    if (char === "'") {
      if (raw[index + 1] === "'") {
        result += "'"
        index += 1
        continue
      }
      if (raw.slice(index + 1).trim() !== '') {
        fail('invalid_scalar', 'Unexpected characters after quoted string', lineNo)
      }
      return result
    }
    result += char
  }
  fail('invalid_scalar', 'Unterminated single-quoted string', lineNo)
}

function parseDoubleQuoted(raw: string, lineNo: number): string {
  let result = ''
  for (let index = 1; index < raw.length; index += 1) {
    const char = raw[index]!
    if (char === '"') {
      if (raw.slice(index + 1).trim() !== '') {
        fail('invalid_scalar', 'Unexpected characters after quoted string', lineNo)
      }
      return result
    }
    if (char === '\\') {
      index += 1
      if (index >= raw.length) fail('invalid_scalar', 'Unterminated escape sequence', lineNo)
      const escape = raw[index]!
      switch (escape) {
        case 'n':
          result += '\n'
          break
        case 'r':
          result += '\r'
          break
        case 't':
          result += '\t'
          break
        case 'b':
          result += '\b'
          break
        case 'f':
          result += '\f'
          break
        case '0':
          result += '\0'
          break
        case '"':
          result += '"'
          break
        case '\\':
          result += '\\'
          break
        case '/':
          result += '/'
          break
        case 'u': {
          const hex = raw.slice(index + 1, index + 5)
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
            fail('invalid_scalar', 'Invalid unicode escape sequence', lineNo)
          }
          result += String.fromCharCode(parseInt(hex, 16))
          index += 4
          break
        }
        default:
          result += escape
      }
    } else {
      result += char
    }
  }
  fail('invalid_scalar', 'Unterminated double-quoted string', lineNo)
}

function parseKey(raw: string, lineNo: number): string {
  if (raw.length === 0) fail('invalid_syntax', 'Empty key', lineNo)
  let key: string
  if (raw[0] === '"' || raw[0] === "'") {
    const parsed = parseInlineValue(raw, lineNo)
    if (typeof parsed !== 'string') fail('invalid_syntax', 'Invalid key', lineNo)
    key = parsed
  } else {
    key = raw.trim()
    if (/^[&*!]/.test(key)) {
      fail('unsupported_syntax', 'Anchors, aliases, and tags are not supported; quote the key', lineNo)
    }
  }
  if (key.length === 0) fail('invalid_syntax', 'Empty key', lineNo)
  if (FORBIDDEN_KEYS.has(key)) fail('prototype_pollution', `Forbidden key "${key}"`, lineNo)
  return key
}

function parseInlineValue(raw: string, lineNo: number): unknown {
  const value = raw.trim()
  if (value === '') return null
  if (value.startsWith('[')) {
    if (!value.endsWith(']')) fail('invalid_syntax', 'Unterminated inline array', lineNo)
    const inner = value.slice(1, -1).trim()
    if (inner === '') return []
    const parts = splitTopLevel(inner, ',', lineNo)
    return parts.map((part) => {
      const item = part.trim()
      if (item === '') fail('invalid_syntax', 'Empty inline array item', lineNo)
      return parseInlineValue(item, lineNo)
    })
  }
  if (value.startsWith('{')) {
    if (!value.endsWith('}')) fail('invalid_syntax', 'Unterminated inline object', lineNo)
    const inner = value.slice(1, -1).trim()
    const result = Object.create(null) as ParseObject
    if (inner === '') return result
    const parts = splitTopLevel(inner, ',', lineNo)
    for (const part of parts) {
      const entry = part.trim()
      if (entry === '') fail('invalid_syntax', 'Empty inline object entry', lineNo)
      // Unquoted names may contain colons (`ticker:btc: {}`), so prefer a colon followed by a space.
      const spaced = entry[0] === '"' || entry[0] === "'" ? -1 : findColon(entry, true, true)
      const colon = spaced === -1 ? findColon(entry, false, true) : spaced
      if (colon === -1) fail('invalid_syntax', 'Expected "key: value" in inline object', lineNo)
      const key = parseKey(entry.slice(0, colon).trim(), lineNo)
      if (Object.hasOwn(result, key)) fail('duplicate_key', `Duplicate key "${key}"`, lineNo)
      const rawValue = entry.slice(colon + 1).trim()
      setOwn(result, key, rawValue === '' ? null : parseInlineValue(rawValue, lineNo))
    }
    return result
  }
  if (value[0] === '"') return parseDoubleQuoted(value, lineNo)
  if (value[0] === "'") return parseSingleQuoted(value, lineNo)
  if (value.startsWith(']') || value.startsWith('}')) {
    fail('invalid_syntax', `Unexpected "${value[0]}"`, lineNo)
  }
  if (/^[|>&*!]/.test(value)) {
    fail(
      'unsupported_syntax',
      'Block scalars, anchors, aliases, and tags are not supported; quote the value to use it as text',
      lineNo,
    )
  }
  const lower = value.toLowerCase()
  if (lower === 'null' || value === '~') return null
  if (lower === 'true') return true
  if (lower === 'false') return false
  if (NUMBER_PATTERN.test(value)) {
    const number = Number(value)
    if (Number.isFinite(number)) return number
  }
  return value
}

function parseMapping(
  lines: Line[],
  startIndex: number,
  indent: number,
  initial?: { content: string; line: number },
): [ParseObject, number] {
  const result = Object.create(null) as ParseObject
  let index = startIndex

  const parseEntry = (content: string, lineNo: number): void => {
    const colon = findColon(content, true)
    if (colon === -1) fail('invalid_syntax', 'Expected "key: value"', lineNo)
    const key = parseKey(content.slice(0, colon).trim(), lineNo)
    if (Object.hasOwn(result, key)) fail('duplicate_key', `Duplicate key "${key}"`, lineNo)
    const rawValue = content.slice(colon + 1).trim()
    let value: unknown
    if (rawValue === '') {
      if (index < lines.length && lines[index]!.indent > indent) {
        const nextLine = lines[index]!
        const [nested, nextIndex] = parseNode(lines, index, nextLine.indent)
        value = nested
        index = nextIndex
      } else if (
        index < lines.length &&
        lines[index]!.indent === indent &&
        isSequenceItem(lines[index]!.content)
      ) {
        // A list may sit at the same indentation as its key.
        const [nested, nextIndex] = parseSequence(lines, index, indent)
        value = nested
        index = nextIndex
      } else {
        value = null
      }
    } else {
      value = parseInlineValue(rawValue, lineNo)
    }
    setOwn(result, key, value)
  }

  if (initial) parseEntry(initial.content, initial.line)

  while (index < lines.length) {
    const line = lines[index]!
    if (line.indent < indent) break
    if (line.indent > indent) {
      fail('invalid_indentation', 'Unexpected indentation', line.line)
    }
    if (isSequenceItem(line.content)) {
      fail('invalid_syntax', 'Unexpected list item in mapping', line.line)
    }
    index += 1
    parseEntry(line.content, line.line)
  }
  return [result, index]
}

function parseSequence(lines: Line[], startIndex: number, indent: number): [unknown[], number] {
  const result: unknown[] = []
  let index = startIndex
  while (index < lines.length) {
    const line = lines[index]!
    if (line.indent < indent) break
    if (line.indent > indent) {
      fail('invalid_indentation', 'Unexpected indentation', line.line)
    }
    if (!isSequenceItem(line.content)) break
    const afterDash = line.content.slice(1)
    const leadingMatch = /^[ \t]*/.exec(afterDash)
    const leading = leadingMatch ? leadingMatch[0]!.length : 0
    const rest = afterDash.slice(leading).trim()
    const restStart = 1 + leading
    index += 1
    if (rest === '') {
      if (index < lines.length && lines[index]!.indent > indent) {
        const nextLine = lines[index]!
        const [nested, nextIndex] = parseNode(lines, index, nextLine.indent)
        result.push(nested)
        index = nextIndex
      } else {
        result.push(null)
      }
    } else if (isSequenceItem(rest)) {
      fail('unsupported_syntax', 'Nested lists on one line are not supported', line.line)
    } else if (findColon(rest, true) !== -1) {
      const mapIndent = indent + restStart
      const [map, nextIndex] = parseMapping(lines, index, mapIndent, { content: rest, line: line.line })
      result.push(map)
      index = nextIndex
    } else {
      result.push(parseInlineValue(rest, line.line))
    }
  }
  return [result, index]
}

function parseNode(lines: Line[], index: number, indent: number): [unknown, number] {
  const line = lines[index]
  if (!line) fail('invalid_syntax', 'Unexpected end of document')
  if (line.indent !== indent) fail('invalid_indentation', 'Unexpected indentation', line.line)
  if (line.content.startsWith('{') || line.content.startsWith('[')) {
    return [parseInlineValue(line.content, line.line), index + 1]
  }
  if (isSequenceItem(line.content)) return parseSequence(lines, index, indent)
  return parseMapping(lines, index, indent)
}

export function parseTopicSocketYaml(yaml: string): TopicSocketSpec {
  if (typeof yaml !== 'string') {
    throw new TopicSocketSpecError('Invalid topic socket spec', [
      { path: '$', code: 'invalid_type', message: 'Expected a YAML string' },
    ])
  }
  const lines = preprocess(yaml)
  if (lines.length === 0) {
    throw new TopicSocketSpecError('Invalid topic socket spec', [
      { path: '$', code: 'empty_document', message: 'YAML document is empty' },
    ])
  }
  const [value, nextIndex] = parseNode(lines, 0, lines[0]!.indent)
  if (nextIndex < lines.length) {
    fail('invalid_syntax', 'Unexpected content', lines[nextIndex]!.line)
  }
  return validateTopicSocketSpec(value)
}
