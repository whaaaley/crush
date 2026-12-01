import { describe, expect, it } from 'vite-plus/test'
import { callStepInput, exportCallOutput } from './capture.schema.ts'

describe('callStepInput', () => {
  it('takes a step numbered from one and refuses step zero', { meta: { steps: 0 } }, () => {
    const step = { step: 1, siteKey: 'k', side: 'true', passes: 1 }
    expect([callStepInput.safeParse(step).success, callStepInput.safeParse({ ...step, step: 0 }).success]).toEqual([true, false])
  })
})

describe('exportCallOutput', () => {
  it('takes a stored call with its file, its place and its whole path', { meta: { steps: 0 } }, () => {
    const call = { exportKey: 'e', testKey: 't', parent: null, depth: 0, args: [1], outcome: 'returned', result: 2, thrownAt: null, steps: [], isPathCut: false, file: 'a.test.ts', position: 0, path: [] }
    expect(exportCallOutput.safeParse(call).success).toEqual(true)
  })
})
