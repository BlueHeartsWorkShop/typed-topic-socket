import { describe, expect, it } from 'vitest'
import { parseTopicSocketYaml } from '../src/spec'
import fixture from './fixtures/yaml-conformance.json'

// Expected values come from a reference YAML parser, see `generator` in the fixture.
describe('YAML subset conformance', () => {
  it.each(fixture.cases)('matches the reference parser for %j', ({ yaml, expected }) => {
    expect(parseTopicSocketYaml(yaml)).toEqual(expected)
  })
})
