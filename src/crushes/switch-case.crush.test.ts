import { describe, expect, it } from 'vite-plus/test'
import { removalsOf } from './crush.testing.ts'
import { switchCase } from './switch-case.crush.ts'

describe('switchCase', () => {
  it('removes a case whole when only its label reaches it, and keeps the statements of one an earlier case falls into', { meta: { steps: 6828 } }, () => {
    const source = 'const f = (n: number) => {\n  switch (n) {\n    case 1:\n      return 1\n    case 2:\n      n++\n    case 3:\n      return n\n  }\n  return 0\n}\n'
    expect(removalsOf(switchCase, source)).toEqual([
      'case: const f = (n: number) => {\n  switch (n) {\n    case 1:\n      return 1\n    case 2:\n      n++\n    \n      return n\n  }\n  return 0\n}\n',
      'case: const f = (n: number) => {\n  switch (n) {\n    case 1:\n      return 1\n    case 3:\n      return n\n  }\n  return 0\n}\n',
      'case: const f = (n: number) => {\n  switch (n) {\n    case 2:\n      n++\n    case 3:\n      return n\n  }\n  return 0\n}\n',
    ])
  })

  it("drops a case's label through its colon, past one a comment writes", { meta: { steps: 5551 } }, () => {
    const source = 'const f = (n: number) => {\n  switch (n) {\n    case 1:\n      n++\n    case 2 /* : */:\n      return n\n  }\n  return 0\n}\n'
    expect(removalsOf(switchCase, source)).toEqual([
      'case: const f = (n: number) => {\n  switch (n) {\n    case 1:\n      n++\n    \n      return n\n  }\n  return 0\n}\n',
      'case: const f = (n: number) => {\n  switch (n) {\n    case 2 /* : */:\n      return n\n  }\n  return 0\n}\n',
    ])
  })

  it('removes whole a case declaring a name nothing outside it reads', { meta: { steps: 5709 } }, () => {
    const source = 'const f = (n: number) => {\n  switch (n) {\n    case 1:\n      let m = n\n      return m\n  }\n  return 0\n}\n'
    expect(removalsOf(switchCase, source)).toEqual(['case: const f = (n: number) => {\n  switch (n) {\n  }\n  return 0\n}\n'])
  })

  it('offers no removal of a first case declaring a name a later case reads, whose statements no label would hold', { meta: { steps: 7389 } }, () => {
    const source = 'const f = (n: number) => {\n  switch (n) {\n    case 1:\n      var m = 1\n    case 2:\n      m = 2\n      return m\n  }\n  return 0\n}\n'
    expect(removalsOf(switchCase, source)).toEqual(['case: const f = (n: number) => {\n  switch (n) {\n    case 1:\n      var m = 1\n    \n      m = 2\n      return m\n  }\n  return 0\n}\n'])
  })

  it('drops the whole label of a case or a default an earlier clause falls into, colons in its test included', { meta: { steps: 8343 } }, () => {
    expect(removalsOf(switchCase, 'const f = (x: number, a: boolean, b: number, c: number) => {\n  switch (x) {\n    case 1:\n      x++\n    case a ? b : c:\n      x++\n    default:\n      return x\n  }\n}\n')).toEqual([
      'case: const f = (x: number, a: boolean, b: number, c: number) => {\n  switch (x) {\n    case 1:\n      x++\n    \n      x++\n    default:\n      return x\n  }\n}\n',
      'case: const f = (x: number, a: boolean, b: number, c: number) => {\n  switch (x) {\n    case a ? b : c:\n      x++\n    default:\n      return x\n  }\n}\n',
      'default: const f = (x: number, a: boolean, b: number, c: number) => {\n  switch (x) {\n    case 1:\n      x++\n    case a ? b : c:\n      x++\n    \n      return x\n  }\n}\n',
    ])
  })

  it('removes a case whose test holds a colon with its whole label', { meta: { steps: 6338 } }, () => {
    expect(removalsOf(switchCase, 'const f = (x: number, a: boolean, b: number, c: number) => {\n  switch (x) {\n    case a ? b : c:\n      return 1\n  }\n  return 0\n}\n')).toEqual([
      'case: const f = (x: number, a: boolean, b: number, c: number) => {\n  switch (x) {\n  }\n  return 0\n}\n',
    ])
  })

  it('removes whole a first clause whose block declares by let a name a later clause reads, as the block keeps it to itself', { meta: { steps: 9236 } }, () => {
    expect(removalsOf(switchCase, 'const f = (x: number, c: boolean) => {\n  switch (x) {\n    case 1:\n      if (c) { let v = 1; g(v) }\n      break\n    case 2:\n      return v\n  }\n  return 0\n}\n')).toEqual([
      'case: const f = (x: number, c: boolean) => {\n  switch (x) {\n    case 1:\n      if (c) { let v = 1; g(v) }\n      break\n  }\n  return 0\n}\n',
      'case: const f = (x: number, c: boolean) => {\n  switch (x) {\n    case 2:\n      return v\n  }\n  return 0\n}\n',
    ])
  })

  it('keeps a first clause declaring a var a later clause reads, nested in a block, and removes the later one whole', { meta: { steps: 8295 } }, () => {
    expect(removalsOf(switchCase, 'const f = (x: number, c: boolean) => {\n  switch (x) {\n    case 1:\n      if (c) { var v = 1 }\n      break\n    case 2:\n      return v\n  }\n  return 0\n}\n')).toEqual([
      'case: const f = (x: number, c: boolean) => {\n  switch (x) {\n    case 1:\n      if (c) { var v = 1 }\n      break\n  }\n  return 0\n}\n',
    ])
  })
})
