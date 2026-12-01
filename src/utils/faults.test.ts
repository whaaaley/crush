import { describe, expect, it } from 'vite-plus/test'
import { heldOr, noFaults } from './faults.ts'

describe('All Fault Tests', () => {
  describe('heldOr', () => {
    it('gives the value held and keeps no error', { meta: { steps: 1 } }, () => {
      const faults = noFaults()
      const held = [1]
      expect([heldOr(faults, held, [], 'list'), faults]).toEqual([held, { error: null }])
    })

    it('gives a copy of the stand-in for a missing value and keeps the first error, named by what was missing', { meta: { steps: 4 } }, () => {
      const faults = noFaults()
      const standIn = [2]
      const first = heldOr(faults, null, standIn, 'list')
      const second = heldOr(faults, undefined, standIn, 'map')
      first.push(3)
      expect([first, second, faults.error?.message]).toEqual([[2, 3], [2], 'no list'])
    })
  })
})
