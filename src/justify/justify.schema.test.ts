import { describe, expect, it } from 'vite-plus/test'
import { basisPattern, justificationInput } from './justify.schema.ts'

describe('basisPattern', () => {
  it('matches 64 lowercase hex digits and nothing shorter or in capitals', { meta: { steps: 0 } }, () => {
    expect(['a'.repeat(64), 'a'.repeat(63), 'A'.repeat(64)].map((basis) => basisPattern.test(basis))).toEqual([true, false, false])
  })
})

describe('justificationInput', () => {
  it('refuses a reason that is only space', { meta: { steps: 0 } }, () => {
    const justification = { id: 'tell|src/a.ts|f|0|x', basis: '0'.repeat(64), reason: 'it holds' }
    expect([justificationInput.safeParse(justification).success, justificationInput.safeParse({ ...justification, reason: '  ' }).success]).toEqual([true, false])
  })
})
