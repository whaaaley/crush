import { describe, expect, it } from 'vite-plus/test'
import { decodeReachKey, encodeReachKey, type ReachKey } from './keys.ts'

describe('reach keys', () => {
  it('round trips each kind, including a quoted export name and the named star', { meta: { steps: 12 } }, () => {
    const keys: ReachKey[] = [
      ['file', 'a.ts'],
      ['namespace', 'a.ts'],
      ['export', 'a.ts', '*'],
      ['export', 'a.ts', '"'.repeat(1020)],
      ['binding', 'a.ts', 0],
      ['function', 'a.ts', 7],
    ]
    const encoded = keys.map(encodeReachKey)
    expect(new Set(encoded).size).toBe(keys.length)
    expect(encoded.map(decodeReachKey)).toEqual(keys)
  })

  it('refuses malformed keys and export names beyond the field limit', { meta: { steps: 7 } }, () => {
    const encoded = ['broken', '["namespace","a.ts","*"]', encodeReachKey(['export', 'a.ts', '"'.repeat(2049)])]
    expect(encoded.map(decodeReachKey)).toEqual([null, null, null])
  })
})
