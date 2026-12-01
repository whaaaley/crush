import { describe, expect, it } from 'vite-plus/test'
import { removalsOf, sitesOf } from './crush.testing.ts'
import { optionalChain } from './optional-chain.crush.ts'

describe('optionalChain', () => {
  describe(
    'sitesIn',
    {
      meta: { justifies: [{ id: 'tell|src/crushes/optional-chain.crush.ts|sitesIn|0|[]', basis: '65388bdedec3df4511ba8cb2caa5f186b04e629b15e1325ff9c0174154eaa41c', reason: 'a made-up entry has no span, so no link ever falls inside it' }] },
    },
    () => {
      it('reads a chain on a plain name as undefined once its object is always absent', { meta: { steps: 3009 } }, () => {
        expect(removalsOf(optionalChain, 'const f = (a?: { x: number }) => a?.x\n')).toEqual(['absent: const f = (a?: { x: number }) => a.x\n', 'present: const f = (a?: { x: number }) => undefined\n'])
      })
    },
  )

  it('makes plain the link it decides, past a question mark a comment before it writes', { meta: { steps: 3033 } }, () => {
    expect(removalsOf(optionalChain, 'const f = (a?: { x: number }) => a /* ?. */ ?.x\n')).toEqual(['absent: const f = (a?: { x: number }) => a /* ?. */ .x\n', 'present: const f = (a?: { x: number }) => undefined\n'])
  })

  it('still runs an object that does work, voiding what it gives', { meta: { steps: 7134 } }, () => {
    expect(removalsOf(optionalChain, 'const f = (g: Get) => {\n  const v = g()?.x\n  g()?.run()\n  return v\n}\n')).toEqual([
      'absent: const f = (g: Get) => {\n  const v = g().x\n  g()?.run()\n  return v\n}\n',
      'absent: const f = (g: Get) => {\n  const v = g()?.x\n  g().run()\n  return v\n}\n',
      'present: const f = (g: Get) => {\n  const v = (void g())\n  g()?.run()\n  return v\n}\n',
      'present: const f = (g: Get) => {\n  const v = g()?.x\n  void g()\n  return v\n}\n',
    ])
  })

  it('makes each link of a chain plain, or reads the chain as undefined while still running the object before the link', { meta: { steps: 4555 } }, () => {
    expect(removalsOf(optionalChain, 'const f = (a: A, k: string) => a?.[k]?.(1)?.b\n')).toEqual([
      'absent: const f = (a: A, k: string) => a?.[k](1)?.b\n',
      'absent: const f = (a: A, k: string) => a?.[k]?.(1).b\n',
      'absent: const f = (a: A, k: string) => a[k]?.(1)?.b\n',
      'present: const f = (a: A, k: string) => (void a?.[k])\n',
      'present: const f = (a: A, k: string) => (void a?.[k]?.(1))\n',
      'present: const f = (a: A, k: string) => undefined\n',
    ])
  })

  it('makes a zero-argument optional call plain, or reads it as undefined, so a cleanup no test needs is asked about', { meta: { steps: 3209 } }, () => {
    expect(removalsOf(optionalChain, 'const f = (cleanup?: () => void) => {\n  cleanup?.()\n}\n')).toEqual([
      'absent: const f = (cleanup?: () => void) => {\n  cleanup()\n}\n',
      'present: const f = (cleanup?: () => void) => {\n  undefined\n}\n',
    ])
  })

  it('reads only its own chain as undefined inside parentheses', { meta: { steps: 3484 } }, () => {
    expect(removalsOf(optionalChain, 'const f = (a: A) => (a?.b)?.c\n')).toEqual([
      'absent: const f = (a: A) => (a.b)?.c\n',
      'absent: const f = (a: A) => (a?.b).c\n',
      'present: const f = (a: A) => (undefined)?.c\n',
      'present: const f = (a: A) => undefined\n',
    ])
  })

  it('forces the link absent as no side and present as the true side', { meta: { steps: 2971 } }, () => {
    expect(sitesOf(optionalChain, 'const f = (a?: { x: number }) => a?.x\n').map(({ side, forced }) => ({ side, forced }))).toEqual([
      { side: 'absent', forced: false },
      { side: 'present', forced: true },
    ])
  })

  it('keeps the object before a link written with a space', { meta: { steps: 2687 } }, () => {
    expect(removalsOf(optionalChain, 'const f = (a: A) => a ?.b\n')).toEqual(['absent: const f = (a: A) => a .b\n', 'present: const f = (a: A) => undefined\n'])
  })
})
