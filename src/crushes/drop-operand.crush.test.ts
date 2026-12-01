import { describe, expect, it } from 'vite-plus/test'
import { removalsOf, sitesOf } from './crush.testing.ts'
import { dropOperand } from './drop-operand.crush.ts'

describe('dropOperand', () => {
  it('drops each operand of a test, keeping the rest of its chain', { meta: { steps: 4969 } }, () => {
    expect(removalsOf(dropOperand, 'const f = (a: boolean, b: boolean, c: boolean) => (a && b || c ? 1 : 2)\n')).toEqual([
      'false: const f = (a: boolean, b: boolean, c: boolean) => (a && b ? 1 : 2)\n',
      'true: const f = (a: boolean, b: boolean, c: boolean) => (a || c ? 1 : 2)\n',
      'true: const f = (a: boolean, b: boolean, c: boolean) => (b || c ? 1 : 2)\n',
    ])
  })

  it('drops each operand of a do...while test', { meta: { steps: 5218 } }, () => {
    expect(removalsOf(dropOperand, 'const f = (a: boolean, b: boolean, g: () => void) => {\n  do g()\n  while (a && b)\n}\n')).toEqual([
      'true: const f = (a: boolean, b: boolean, g: () => void) => {\n  do g()\n  while (a)\n}\n',
      'true: const f = (a: boolean, b: boolean, g: () => void) => {\n  do g()\n  while (b)\n}\n',
    ])
  })

  it('drops each operand of an expression callback that decides', { meta: { steps: 5252 } }, () => {
    expect(removalsOf(dropOperand, 'const f = (xs: X[]) => xs.filter((x) => x.a && x.b)\n')).toEqual(['true: const f = (xs: X[]) => xs.filter((x) => x.a)\n', 'true: const f = (xs: X[]) => xs.filter((x) => x.b)\n'])
  })

  it('offers nothing for a ?? test, which has no operand to drop', { meta: { steps: 5216 } }, () => {
    expect(removalsOf(dropOperand, 'const f = (a: boolean | null, b: boolean, g: () => void) => {\n  while (a ?? b) g()\n}\n')).toEqual([])
  })

  it('names each side by the value it forces, written as text', { meta: { steps: 5087 } }, () => {
    expect(sitesOf(dropOperand, 'const f = (a: boolean, b: boolean, g: G) => {\n  while (a && b) g()\n}\n').map(({ side, forced }) => ({ side, forced }))).toEqual([
      { side: 'true', forced: true },
      { side: 'true', forced: true },
    ])
  })

  it('drops only operands, leaving a ?? that is itself a side of the chain', { meta: { steps: 6365 } }, () => {
    expect(removalsOf(dropOperand, 'const f = (a: boolean | null, b: boolean, c: boolean, g: G) => {\n  if ((a ?? b) && c) g()\n}\n')).toEqual([
      'true: const f = (a: boolean | null, b: boolean, c: boolean, g: G) => {\n  if ((a ?? b)) g()\n}\n',
      'true: const f = (a: boolean | null, b: boolean, c: boolean, g: G) => {\n  if (c) g()\n}\n',
    ])
  })

  it('offers nothing for a chain outside any test', { meta: { steps: 2837 } }, () => {
    expect(removalsOf(dropOperand, 'const f = (a: boolean, b: boolean) => a && b\n')).toEqual([])
  })
})
