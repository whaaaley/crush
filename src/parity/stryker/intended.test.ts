import { beforeAll, describe, expect, it } from 'vite-plus/test'
import { pairArrowBodies } from './intended.ts'
import { type Edit, editOf } from './normalize.ts'

const source = 'const f = (a) => a + 1'
const arrows = new Map([['10:22', '17:22']])
const unset: Edit = { mutator: '', at: 0, removed: '', added: '', mutant: { mutator: '', start: 0, end: 0, replacement: '' } }
let whole = unset
let body = unset
beforeAll(() => {
  whole = editOf(source, { mutator: 'ArrowFunction', start: 10, end: 22, replacement: '() => undefined' })
  body = editOf(source, { mutator: 'ArrowFunction', start: 17, end: 22, replacement: 'undefined' })
})

describe('pairArrowBodies', () => {
  it("pairs StrykerJS's whole-arrow mutant with crush's body-only one at the same arrow", { meta: { steps: 12 } }, () => {
    expect(pairArrowBodies({ stryker: [whole], crush: [body], arrows })).toEqual({ paired: 1, stryker: [], crush: [] })
  })

  it("leaves StrykerJS's arrow mutant unpaired when crush made no body mutant there", { meta: { steps: 6 } }, () => {
    expect(pairArrowBodies({ stryker: [whole], crush: [], arrows })).toEqual({ paired: 0, stryker: [whole], crush: [] })
  })

  it("leaves crush's body mutant unpaired when StrykerJS made no arrow mutant there", { meta: { steps: 7 } }, () => {
    expect(pairArrowBodies({ stryker: [], crush: [body], arrows })).toEqual({ paired: 0, stryker: [], crush: [body] })
  })

  it('leaves a crush body mutant that writes anything but `undefined` unpaired', { meta: { steps: 210 } }, () => {
    const other = editOf(source, { mutator: 'ArrowFunction', start: 17, end: 22, replacement: 'null' })
    expect(pairArrowBodies({ stryker: [whole], crush: [other], arrows })).toEqual({ paired: 0, stryker: [whole], crush: [other] })
  })
})
