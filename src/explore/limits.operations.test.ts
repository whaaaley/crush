import { describe, expect, it } from 'vite-plus/test'
import { exploreBudgetOf, exploreLimitsInput } from './limits.operations.ts'

describe('All Explore Limits Tests', () => {
  describe('limits', () => {
    it('refuses a negative time and a run count below the unlimited one', { meta: { steps: 0 } }, () => {
      expect([exploreLimitsInput.safeParse({ maxTotalTime: -1 }).success, exploreLimitsInput.safeParse({ runs: -2 }).success]).toEqual([false, false])
    })

    it('accepts the least time and run count', { meta: { steps: 0 } }, () => {
      expect(exploreLimitsInput.parse({ maxTotalTime: 0, runs: -1 })).toEqual({ maxTotalTime: 0, runs: -1 })
    })
  })

  describe('budget', () => {
    it('stops at the first of the time and run limits', { meta: { steps: 7 } }, () => {
      let now = 0
      const budget = exploreBudgetOf({ maxTotalTime: 2, runs: 2 }, () => now)
      expect(budget.takeRun()).toBe(true)
      now = 2000
      expect([budget.remainingMs(), budget.takeRun(), budget.used()]).toEqual([0, false, 1])
    })

    it('stops at the run limit while time remains', { meta: { steps: 9 } }, () => {
      const budget = exploreBudgetOf({ maxTotalTime: 2, runs: 1 }, () => 0)
      expect([budget.takeRun(), budget.isLeft(), budget.takeRun(), budget.used()]).toEqual([true, false, false, 1])
    })

    it('has time left just before its limit', { meta: { steps: 3 } }, () => {
      let now = 0
      const budget = exploreBudgetOf({ maxTotalTime: 2, runs: -1 }, () => now)
      now = 1999
      expect([budget.remainingMs(), budget.isLeft()]).toEqual([1, true])
    })

    it('has unlimited time and calls when options are absent', { meta: { steps: 7 } }, () => {
      const budget = exploreBudgetOf(exploreLimitsInput.parse({}), () => 100_000)
      expect([budget.remainingMs(), budget.takeRun(), budget.takeRun()]).toEqual([Infinity, true, true])
    })
  })
})
