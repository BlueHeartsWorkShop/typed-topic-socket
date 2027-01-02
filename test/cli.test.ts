import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

let dir: string

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'tts-cli-'))
  writeFileSync(join(dir, 'ok.yaml'), 'topics:\n  chat: {}\n')
  writeFileSync(join(dir, 'bad.yaml'), 'topics: []\n')
  writeFileSync(join(dir, 'empty.yaml'), '')
})

afterAll(() => rmSync(dir, { recursive: true, force: true }))

async function runCli(...args: string[]): Promise<number | string | null | undefined> {
  const { argv, exitCode } = process
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    process.argv = [argv[0]!, 'cli', ...args]
    vi.resetModules()
    await import('../src/cli')
    return process.exitCode
  } finally {
    process.argv = argv
    process.exitCode = exitCode
    vi.restoreAllMocks()
  }
}

describe('cli exit codes', () => {
  it('exits 0 for help and a valid spec', async () => {
    expect(await runCli('--help')).toBe(0)
    expect(await runCli('validate', join(dir, 'ok.yaml'))).toBe(0)
  })

  it('writes the generated file', async () => {
    const out = join(dir, 'out.ts')
    expect(await runCli('generate', join(dir, 'ok.yaml'), '-o', out)).toBe(0)
    expect(readFileSync(out, 'utf8')).toContain('export type TopicName = "chat"')
  })

  it('exits 1 for usage errors, unreadable files, and invalid specs', async () => {
    expect(await runCli()).toBe(1)
    expect(await runCli('bogus')).toBe(1)
    expect(await runCli('validate')).toBe(1)
    expect(await runCli('generate', join(dir, 'ok.yaml'), '-o')).toBe(1)
    expect(await runCli('validate', join(dir, 'missing.yaml'))).toBe(1)
    expect(await runCli('validate', join(dir, 'empty.yaml'))).toBe(1)
    expect(await runCli('validate', join(dir, 'bad.yaml'))).toBe(1)
    expect(await runCli('generate', join(dir, 'bad.yaml'))).toBe(1)
  })
})
