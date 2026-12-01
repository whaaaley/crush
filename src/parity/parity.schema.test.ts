import { describe, expect, it } from 'vite-plus/test'
import { parityInput } from './parity.schema.ts'

describe('parityInput', () => {
  it('refuses an empty folder by naming the variable to set', { meta: { steps: 0 } }, () => {
    const { error } = parityInput.safeParse({ folder: '', ports: '/crush/src' })
    expect(error?.issues.map(({ message }) => message)).toEqual(['parityFolder names no folder to check, so set it in vite.config.ts and run `vp run parity:eslint`'])
  })

  it('reads a folder and the ports to check on it', { meta: { steps: 0 } }, () => {
    const input = { folder: '/corpus', ports: '/crush/src' }
    expect(parityInput.parse(input)).toEqual(input)
  })
})
