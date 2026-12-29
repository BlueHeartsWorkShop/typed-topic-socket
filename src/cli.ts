#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { generateTopicSocketTypes } from './spec/codegen'
import { TopicSocketSpecError } from './spec/types'
import { parseTopicSocketYaml } from './spec/yaml'

const USAGE = `Usage:
  typed-topic-socket validate <input.yaml>
  typed-topic-socket generate <input.yaml> [-o <out.ts>]`

function failUsage(message?: string): number {
  if (message) console.error(message)
  console.error(USAGE)
  return 1
}

function parseGenerateArgs(args: string[]): { input: string; output?: string } | undefined {
  let input: string | undefined
  let output: string | undefined
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!
    if (arg === '-o' || arg === '--output') {
      const value = args[index + 1]
      if (value === undefined || value.startsWith('-')) return undefined
      output = value
      index += 1
    } else if (arg.startsWith('-')) {
      return undefined
    } else if (input === undefined) {
      input = arg
    } else {
      return undefined
    }
  }
  if (input === undefined) return undefined
  return output === undefined ? { input } : { input, output }
}

function run(argv: string[]): number {
  const [command, ...args] = argv
  if (command === undefined) return failUsage()
  if (command === '-h' || command === '--help' || command === 'help') {
    console.log(USAGE)
    return 0
  }

  try {
    if (command === 'validate') {
      if (args.length !== 1) return failUsage('validate requires exactly one input file')
      const input = args[0]!
      parseTopicSocketYaml(readFileSync(input, 'utf8'))
      console.log(`Valid spec: ${input}`)
      return 0
    }

    if (command === 'generate') {
      const parsed = parseGenerateArgs(args)
      if (!parsed) return failUsage('generate requires an input file and optional -o <out.ts>')
      const spec = parseTopicSocketYaml(readFileSync(parsed.input, 'utf8'))
      const code = generateTopicSocketTypes(spec)
      if (parsed.output === undefined) {
        process.stdout.write(code)
      } else {
        writeFileSync(parsed.output, code, 'utf8')
        console.log(`Generated ${parsed.output}`)
      }
      return 0
    }

    return failUsage(`Unknown command: ${command}`)
  } catch (error) {
    if (error instanceof TopicSocketSpecError) {
      console.error(`Invalid topic socket spec (${error.issues.length} issue${error.issues.length === 1 ? '' : 's'}):`)
      for (const issue of error.issues) {
        console.error(`  ${issue.path}: [${issue.code}] ${issue.message}`)
      }
    } else if (error instanceof Error) {
      console.error(error.message)
    } else {
      console.error(String(error))
    }
    return 1
  }
}

process.exitCode = run(process.argv.slice(2))
