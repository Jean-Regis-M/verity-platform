import { describe, expect, it } from 'vitest'
import suite from '../../../../tests/fixtures/meaning_suite.json'
import { protectedChanges, wordingToCheck } from './preservation'

// First-run scores are in data/benchmarks/meaning_baseline.json.
describe('meaning suite', () => {
  it.each(suite.changed)('%s is reported', (_, before, after) => {
    expect(protectedChanges(before, after).length > 0 || wordingToCheck(before, after) !== '').toBe(true)
  })

  // wording changes a person would call harmless must not be blocked
  it.each(suite.preserved)('%s is not blocked', (_, before, after) => {
    expect(protectedChanges(before, after)).toEqual([])
  })
})
