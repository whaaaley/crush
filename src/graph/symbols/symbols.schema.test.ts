import { describe, expect, it } from 'vite-plus/test'
import { reachKeyOutput } from './symbols.schema.ts'

describe('All Dependency Graph Schema Tests', () => {
  describe('reachKeyOutput', () => {
    it('accepts a key the graph writes and refuses text that is none', { meta: { steps: 4 } }, () => {
      expect([reachKeyOutput.safeParse('["file","a.ts"]').success, reachKeyOutput.safeParse('["file"]').success]).toEqual([true, false])
    })
  })
})
