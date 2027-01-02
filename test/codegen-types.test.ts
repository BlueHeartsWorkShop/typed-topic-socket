// @vitest-environment node
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { generateTopicSocketTypes } from '../src/spec'
import type { TopicSocketSpec } from '../src/spec'

const NAMES = ['a b', 'a"b', "a'b", 'a\\b', '1', 'ünï', 'x\u2028y', '${z}', '*/', 'toString', 'ticker:btc']

function typecheck(source: string): string[] {
  const file = fileURLToPath(new URL('./__generated__.ts', import.meta.url))
  const options: ts.CompilerOptions = {
    strict: true,
    exactOptionalPropertyTypes: true,
    noUnusedLocals: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    paths: { 'typed-topic-socket': [fileURLToPath(new URL('../src/index.ts', import.meta.url))] },
  }
  const host = ts.createCompilerHost(options)
  const { fileExists, readFile, getSourceFile } = host
  host.fileExists = (name) => name === file || fileExists(name)
  host.readFile = (name) => (name === file ? source : readFile(name))
  host.getSourceFile = (name, language, ...rest) =>
    name === file ? ts.createSourceFile(name, source, language) : getSourceFile(name, language, ...rest)
  const program = ts.createProgram([file], options, host)
  return ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
}

describe('generated code', () => {
  it('type-checks with unusual names and every field type', () => {
    const topics: TopicSocketSpec['topics'] = { empty: {} }
    for (const name of NAMES) {
      topics[name] = {
        events: {
          [name]: 'string?',
          choice: { type: 'enum', values: [name, -1, 1e21, false] },
          never: { type: 'enum', values: [] },
          nested: {
            type: 'object',
            properties: { [name]: { type: 'array', items: { type: 'object', properties: { x: 'null' } } } },
            required: [name],
          },
        },
        requests: { [name]: { request: 'unknown?', response: { type: 'object' } }, bare: {} },
      }
    }
    const usage = `
const socket = createTypedTopicSocket({ url: 'ws://example.com' })
subscribeTopic(socket, 'a b', { 'a b': (value: string | undefined) => value })
sendTopic(socket, '1', '1', undefined)
export const reply: Promise<Record<string, unknown>> = requestTopic(socket, '1', '1', 1)
// @ts-expect-error unknown topic
sendTopic(socket, 'nope', 'n', 1)
// @ts-expect-error wrong payload
sendTopic(socket, '1', '1', 5)
`
    expect(typecheck(generateTopicSocketTypes({ topics }) + usage)).toEqual([])
  }, 30_000)
})
