import { describe, expect, it } from 'vite-plus/test'
import { strykerParityInput } from './stryker.schema.ts'

describe('strykerParityInput', () => {
  it('refuses an empty folder by naming the variable to set', { meta: { steps: 0 } }, () => {
    const { error } = strykerParityInput.safeParse({ folder: '', ports: '/crush/src', every: 'false' })
    expect(error?.issues.map(({ message }) => message)).toEqual(['strykerFolder names no folder to check, so set it in vite.config.ts and run `vp run parity:stryker`'])
  })

  it('refuses text that says neither on nor off by naming the variable holding it', { meta: { steps: 0 } }, () => {
    const { error } = strykerParityInput.safeParse({ folder: '/corpus', ports: '/crush/src', every: 'maybe' })
    expect(error?.issues.map(({ message }) => message)).toEqual(['strykerEvery in vite.config.ts must be `true` or `false`'])
  })

  it('reads a folder, the ports to check on it, and whether to print every port bug of a file from the text the variable holds', { meta: { steps: 0 } }, () => {
    const input = { folder: '/corpus', ports: '/crush/src' }
    expect([strykerParityInput.parse({ ...input, every: 'true' }), strykerParityInput.parse({ ...input, every: 'false' })]).toEqual([
      { ...input, every: true },
      { ...input, every: false },
    ])
  })
})
