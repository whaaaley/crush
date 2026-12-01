import { assert, describe, expect, it } from 'vite-plus/test'
import { parseSync } from 'oxc-parser'
import { editsOf, type Edits } from './edits.ts'
import { poolsOf } from './pools.ts'
import { scripted, seeded } from './draws.testing.ts'
import type { Random } from './draws.ts'
import type { Path } from './reads.ts'

type Setup = { learned?: object[]; seeds?: object[]; kept?: object[]; reads?: Path[] }

const editsFor = (r: Random, { learned = [], seeds = [], kept = [], reads = [] }: Setup = {}): Edits => {
  const pools = poolsOf(r)
  for (const each of learned) pools.learn(each, '')
  for (const each of seeds) pools.learnLengths(each)
  return editsOf({ r, pools, readPathsOf: () => reads, kept: () => kept })
}

const editWith = (draws: number[], input: object, setup?: Setup): object => editsFor(scripted(draws), setup).edit(input)

describe('All Edits Tests', () => {
  const base = { a: 1, inner: { b: 'x' }, list: [{ n: 1 }] }
  const kept = [{ a: 3, inner: { b: 'k' }, list: [{ n: 7 }] }]

  it('redraws a field blindly on the first three rolls', { meta: { steps: 84 } }, () => {
    expect(editWith([3, 0, 5, 2, 0], base, { kept, reads: [['a']] })).toEqual({ ...base, a: 2 })
  })

  it('walks into a nested object, skips nulls, and redraws a known string', { meta: { steps: 135 } }, () => {
    const input = { none: null, inner: { b: 'x' } }
    expect(editWith([1, 0, 0, 0, 0], input, { learned: [{ inner: { b: 'y' } }] })).toEqual({ none: null, inner: { b: 'y' } })
    expect(input).toEqual({ none: null, inner: { b: 'x' } })
  })

  it('draws strings only from the same containing field', { meta: { steps: 322 } }, () => {
    const input = { left: { name: 'original' }, right: { name: 'right' } }
    const learned = [{ left: { name: 'left' }, right: { name: 'other' } }]
    expect(editWith([1, 0, 0, 0, 0], input, { learned })).toEqual({ ...input, left: { name: 'left' } })
    expect(editWith([1, 1, 0, 0, 0], input, { learned })).toEqual({ ...input, right: { name: 'other' } })
  })

  it('grows an export specifier list with exports, even if an import list was learned first', { meta: { steps: 862 } }, () => {
    const [imported] = parseSync('seed.ts', "import { a } from './a'").program.body
    const [exported] = parseSync('seed.ts', "export { a } from './a'").program.body
    const input = { declaration: exported }
    const learned = [{ declaration: imported }, input]
    const edited = editWith([12, 0, 0, 1, 0, 0, 0, 0, 0], input, { learned }) as typeof input
    expect(edited.declaration).toMatchObject({ specifiers: [{ type: 'ExportSpecifier' }, { type: 'ExportSpecifier' }] })
  })

  it('does not splice an import specifier list into an export at the same path', { meta: { steps: 74 } }, () => {
    const [imported] = parseSync('seed.ts', "import { a } from './a'").program.body
    const [exported] = parseSync('seed.ts', "export { a } from './a'").program.body
    const input = { declaration: exported }
    const edited = editWith([10, 0, 0, 1, 0, 0, 0], input, { kept: [{ declaration: imported }] }) as typeof input
    expect(edited.declaration).toMatchObject({ specifiers: [{ type: 'ExportSpecifier' }] })
  })

  it('keeps a binary expression out of an optional chain', { meta: { steps: 20 } }, () => {
    const [chain, cast] = parseSync('seed.ts', 'a?.b; (a + b) as number', { preserveParens: false }).program.body
    assert(chain?.type === 'ExpressionStatement' && cast?.type === 'ExpressionStatement')
    const edited = editWith([10, 0, 0, 0, 0], chain.expression, { kept: [cast.expression] })
    expect(edited).toMatchObject({ type: 'ChainExpression', expression: { type: 'MemberExpression' } })
  })

  it('refuses an optional-chain splice from a different label with the same shape', { meta: { steps: 691 } }, () => {
    const [chain, nonNull, identifier, binary] = parseSync('seed.ts', 'a?.b; (a + b)!; c; a + b', { preserveParens: false }).program.body
    assert(chain?.type === 'ExpressionStatement' && nonNull?.type === 'ExpressionStatement' && identifier?.type === 'ExpressionStatement' && binary?.type === 'ExpressionStatement')
    const learned = [chain.expression, nonNull.expression, identifier.expression, binary.expression]
    const edited = editWith([10, 0, 0, 0, 0], chain.expression, { learned, kept: [nonNull.expression] })
    expect(edited).toEqual(chain.expression)
  })

  it('refuses a label redraw donor from a different containing label with the same shape', { meta: { steps: 886 } }, () => {
    const [chain, nonNull, identifier, binary, otherChain] = parseSync('seed.ts', 'a?.b; (a + b)!; c; a + b; d?.()', { preserveParens: false }).program.body
    assert(chain?.type === 'ExpressionStatement' && nonNull?.type === 'ExpressionStatement' && identifier?.type === 'ExpressionStatement' && binary?.type === 'ExpressionStatement')
    assert(otherChain?.type === 'ExpressionStatement' && otherChain.expression.type === 'ChainExpression')
    const input = chain.expression
    const learned = [input, nonNull.expression, identifier.expression, binary.expression, otherChain.expression]
    expect(editWith([4, 7, 0, 0, 0], input, { learned, reads: [['expression', 'type']] })).toEqual({ ...input, expression: otherChain.expression.expression })
  })

  it('swaps a tagged array element only for one from the same field of a matching holder', { meta: { steps: 33840, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
    const learned = [{ list: [{ kind: 'x', n: 1 }] }, { list: [{ kind: 'z' }] }, { items: [{ kind: 'y', m: 1 }] }, { items: [{ kind: 'w' }] }]
    const input = { list: [{ kind: 'x', n: 1 }] }
    const edits = editsFor(seeded(1), { learned, kept: [input], reads: [['list', '0', 'kind']] })
    const edited = Array.from({ length: 300 }, () => edits.edit(input) as typeof input)
    expect(new Set(edited.flatMap(({ list }) => list.map(({ kind }) => kind)))).toEqual(new Set(['x', 'z']))
  })

  it('walks through a tuple the seeds hold at one length rather than resizing it', { meta: { steps: 176 } }, () => {
    const seed = {
      pairs: [
        [{ a: 1 }, { b: 1 }],
        [{ a: 2 }, { b: 2 }],
      ],
    }
    expect(editWith([12, 0, 0, 0, 1, 0], seed, { seeds: [seed] })).toStrictEqual(seed)
  })

  it('leaves empty holders and boolean fields alone', { meta: { steps: 118 } }, () => {
    expect(editWith([1, 0], {})).toEqual({})
    expect(editWith([1, 0, 0], { flag: true }, { learned: [{ flag: 'x' }] })).toEqual({ flag: true })
    expect(editWith([1, 0, 0], { child: {} })).toEqual({ child: {} })
  })

  it('swaps a nested tagged object whole and leaves a top-level tag alone', { meta: { steps: 244 } }, () => {
    const learned = [{ op: { kind: 'add', n: 1 } }, { op: { kind: 'neg' } }]
    expect(editWith([1, 0, 0, 0, 0], { op: { kind: 'add', n: 5 } }, { learned })).toEqual({ op: { kind: 'neg' } })
    expect(editWith([1, 0, 0], { kind: 'add', n: 5 }, { learned: [{ kind: 'add', n: 1 }, { kind: 'neg' }] })).toEqual({ kind: 'add', n: 5 })
  })

  it('leaves a nested tag alone after its donors are forgotten', { meta: { steps: 151 } }, () => {
    const r = scripted([1, 0, 0, 0])
    const pools = poolsOf(r)
    pools.learn({ op: { kind: 'add', n: 1 } }, '')
    pools.learn({ op: { kind: 'neg' } }, '')
    pools.forget()
    const edits = editsOf({ r, pools, readPathsOf: () => [], kept: () => [] })
    const input = { op: { kind: 'add', n: 5 } }
    expect(edits.edit(input)).toEqual(input)
  })

  it('aims at read fields on the next six rolls', { meta: { steps: 102 } }, () => {
    const setup = { kept, reads: [['a']] }
    expect([4, 9].map((roll) => editWith([roll, 7, 0, 5, 3, 0], base, setup))).toEqual([
      { ...base, a: 3 },
      { ...base, a: 3 },
    ])
  })

  it('draws a known number for one read field on an aimed mode of seven or more', { meta: { steps: 56 } }, () => {
    const setup = { learned: [{ n: 40 }], reads: [['s'], ['n']] }
    expect(editWith([4, 7, 1, 0, 0, 0], { s: 'a', n: 1 }, setup)).toEqual({ s: 'a', n: 40 })
  })

  it('redraws the selected read fields in modes five and six', { meta: { steps: 130 } }, () => {
    const setup = { reads: [['s'], ['n']], learned: [{ s: 'z' }] }
    const input = { s: 'a', n: 1 }
    expect(editWith([4, 5, 2, 0, 3, 0], input, setup)).toEqual({ s: 'z', n: 1 })
    expect(editWith([4, 6, 9, 9, 0], input, setup)).toEqual(input)
  })

  it('redraws only read strings on an aimed mode of four or less', { meta: { steps: 154 } }, () => {
    const setup = { reads: [['s'], ['n']], learned: [{ s: 'z' }] }
    const input = { s: 'a', n: 1 }
    expect(editWith([4, 4, 1, 0, 0], input, setup)).toEqual({ s: 'z', n: 1 })
    expect(editWith([4, 1, 0, 0], input, setup)).toEqual(input)
  })

  it('redraws multiple read strings in one edit while preserving a numeric field', { meta: { steps: 142 } }, () => {
    const setup = { reads: [['x'], ['y'], ['n']], learned: [{ x: 'p', y: 'q', n: 7 }] }
    expect(editWith([4, 4, 1, 0, 1, 0, 0], { x: 'a', y: 'b', n: 1 }, setup)).toEqual({ x: 'p', y: 'q', n: 1 })
  })

  it('skips a read tag and still redraws a later read field', { meta: { steps: 129 } }, () => {
    const setup = { reads: [['op', 'kind'], ['m']], learned: [{ op: { kind: 'add', n: 1 } }, { op: { kind: 'neg' } }, { m: 9 }] }
    expect(editWith([4, 5, 0, 0, 0, 0], { op: { kind: 'add', n: 1 }, m: 1 }, setup)).toEqual({ op: { kind: 'add', n: 1 }, m: 9 })
  })

  it('falls back to a blind redraw when no fields were read', { meta: { steps: 77 } }, () => {
    expect(editWith([4, 0, 0, 0, 0], { a: 1 }, { learned: [{ a: 9 }] })).toEqual({ a: 9 })
  })

  it('splices a shared subtree on either splice roll', { meta: { steps: 232 } }, () => {
    expect([10, 11].map((roll) => editWith([roll, 0, 0, 0, 0], base, { kept }))).toEqual([
      { ...base, inner: { b: 'k' } },
      { ...base, inner: { b: 'k' } },
    ])
  })

  it('splices deeper when selected and leaves scalar fields and unmatched objects alone', { meta: { steps: 201 } }, () => {
    const input = { a: { b: { c: 1 }, x: 0 }, n: 3 }
    const setup = { kept: [{ a: { b: { c: 2 }, x: 1 }, n: { deep: 1 } }] }
    expect(editWith([10, 0, 0, 1, 0, 0, 0], input, setup)).toEqual({ a: { b: { c: 2 }, x: 0 }, n: 3 })
    expect(editWith([10, 0, 0], input, { kept: [{ x: 1 }] })).toEqual(input)
  })

  it(
    'resizes arrays on the last roll, including arrays below an object',
    {
      meta: {
        steps: 316,
        justifies: [
          {
            id: 'crush|src/explore/utils/edits.ts|editsOf.resize|0|Array.isArray(array)',
            basis: 'b4129923589fd19c86d04ce52ec9ff605b31c0e02bfcbe51fc1ee74f395b3c06',
            reason: 'no change: the resize walk stops only at an array, so the value it resizes is always one and the check never refuses',
          },
          {
            id: 'reach|src/explore/utils/edits.ts|editsOf.resize|0|array',
            basis: '56c56285cc03584abaaa7abbccbec58d3e765c7990dba95de988e340707f609a',
            reason: 'no input: the resize walk stops only at an array, so the field it changes is always one and the side keeping a non-array never runs',
          },
        ],
      },
    },
    () => {
      expect(editWith([12, 1, 1, 1, 0, 0], base, { kept })).toEqual({ ...base, list: [] })
      const input = { a: { list: [{ n: 1 }] } }
      expect(editWith([12, 0, 0, 1, 1, 0, 0], input)).toEqual({ a: { list: [] } })
      expect(editWith([12, 0, 0, 0, 0, 0], input)).toEqual(input)
      expect(editWith([12, 0, 0], { n: 1 })).toEqual({ n: 1 })
    },
  )

  it('fills an empty array from learned elements and leaves it empty without donors', { meta: { steps: 169 } }, () => {
    expect(editWith([12, 0, 1, 0, 0, 0], { items: [] }, { learned: [{ items: [{ n: 4 }] }] })).toEqual({ items: [{ n: 4 }] })
    expect(editWith([12, 0, 1, 0], { items: [] })).toEqual({ items: [] })
  })

  it('leaves an array alone when resize draws an undefined element', { meta: { steps: 70 } }, () => {
    const input = { items: [undefined, 1, 2, 3, 4, 5, 6, 7] }
    expect(editWith([12, 0, 1, 0, 0, 0], input)).toStrictEqual(input)
  })

  it('preserves a hole when resize draws it', { meta: { steps: 70 } }, () => {
    const items = Array<number>(1)
    items.push(1)
    const input = { items }
    expect(editWith([12, 0, 1, 0, 0, 0], input)).toStrictEqual(input)
  })

  it('inserts a learned element at the front, between items, or at the end', { meta: { steps: 357 } }, () => {
    const input = { items: [{ n: 1 }, { n: 2 }] }
    const setup = { learned: [{ items: [{ n: 9 }] }] }
    const inserted = [0, 1, 2].map((index) => editWith([12, 0, 1, 0, 0, 0, index, 0], input, setup))
    expect(inserted).toEqual([{ items: [{ n: 9 }, { n: 1 }, { n: 2 }] }, { items: [{ n: 1 }, { n: 9 }, { n: 2 }] }, { items: [{ n: 1 }, { n: 2 }, { n: 9 }] }])
  })

  it('shortens or lengthens arrays used as twin inputs', { meta: { steps: 104 } }, () => {
    expect(editsFor(scripted([1, 1])).resized([5, 6], 'k')).toEqual([5])
    expect(editsFor(scripted([0, 1, 0])).resized([5, 6], 'k')).toEqual([6, 5, 6])
    expect(editsFor(scripted([0, 0, 0, 1]), { learned: [{ k: [{ d: 1 }] }] }).resized([{ d: 0 }], 'k')).toEqual([{ d: 0 }, { d: 1 }])
    expect(editsFor(scripted([])).resized([], 'k')).toEqual([])
  })

  it('stacks at most three edits and stops stacking on a zero coin', { meta: { steps: 275 } }, () => {
    expect(editWith([3, 0, 5, 1, 1, 3, 0, 5, 2, 1, 3, 0, 5, 3], { a: 0 })).toEqual({ a: 3 })
    expect(editWith([3, 0, 5, 1, 0], { a: 0 })).toEqual({ a: 1 })
  })

  it('reaches blind, aimed, splice and resize outcomes across seeded draws', { meta: { steps: 57568, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
    const edits = editsFor(seeded(1), { learned: [{ a: 9, list: [5] }], kept: [{ a: 3, inner: { b: 'k' }, list: [7] }], reads: [['a']] })
    const input = { a: 1, inner: { b: 'x' }, list: [1] }
    const outcomes = new Set(Array.from({ length: 600 }, () => JSON.stringify(edits.edit(input))))

    expect(input).toEqual({ a: 1, inner: { b: 'x' }, list: [1] })
    expect(outcomes).toContain('{"a":9,"inner":{"b":"x"},"list":[1]}')
    expect(outcomes).toContain('{"a":1,"inner":{"b":"k"},"list":[1]}')
    expect(outcomes).toContain('{"a":1,"inner":{"b":"x"},"list":[]}')
  })
})
