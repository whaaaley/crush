import { describe, expect, it } from 'vite-plus/test'
import {
  timedOutPattern,
  answerSitesOf,
  type FigureSite,
  figuresOf,
  functionsOf,
  askedSideOf,
  backupRidersOf,
  candidatesHashOf,
  candidatesOf,
  caughtOf,
  creditedOf,
  dropsAgree,
  groupOf,
  heldAfter,
  holdBasisOf,
  idleConversionsOf,
  hookedOf,
  isRemovableOf,
  isUnsteadyReached,
  judgedSitesOf,
  mergedOf,
  metaOf,
  pointKeyOf,
  removableOf,
  ridersOf,
  ridingSidesOf,
  shareOf,
  unsettledTestsOf,
  sideKeyOf,
  stalePartsOf,
  fileFailureOf,
  runFailureOf,
  suitedOf,
  runKeyOf,
  testFileOfKey,
  testKeyOf,
  testsUnderOf,
  verdictBasesOf,
  widthOf,
  type Hooks,
} from './judge.operations.ts'
import type { SwitchInput } from '../instrument/instrument.schema.ts'
import type { Candidate, Judged } from './judge.schema.ts'

type Noted = () => void

type Tested = Parameters<typeof removableOf>[0]['tests'][number]

const tests = new Map([
  ['b', { key: 'b', ticks: 5, group: 'g1' }],
  ['a', { key: 'a', ticks: 5, group: 'g2' }],
  ['c', { key: 'c', ticks: 1, group: 'g1' }],
])

describe('ridersOf', () => {
  it('reruns the cheapest test first, then by key, leaving out tests it does not know', { meta: { steps: 6 } }, () => {
    expect(ridersOf(['b', 'a', 'c', 'x', 'c'], tests).map(({ key }) => key)).toEqual(['c', 'a', 'b'])
  })

  it('gives no rider for a reached test it does not know', { meta: { steps: 1 } }, () => {
    expect(ridersOf(['x'], tests)).toEqual([])
  })

  it('orders two tests of different cost by cost alone, whatever their keys', { meta: { steps: 3 } }, () => {
    expect(ridersOf(['b', 'c'], tests).map(({ key }) => key)).toEqual(['c', 'b'])
  })
})

describe('isUnsteadyReached', () => {
  it('holds for a site only unsteady tests reached', () => {
    expect(isUnsteadyReached(['a', 'b'], tests, new Set(['c']))).toBe(true)
  })

  it('fails for a site a steady test reached too', () => {
    expect(isUnsteadyReached(['a', 'c'], tests, new Set(['c']))).toBe(false)
  })

  it('fails for a site no known test reached', () => {
    expect(isUnsteadyReached(['x'], tests, new Set())).toBe(false)
  })
})

describe('testsUnderOf', () => {
  it('names every test under each suite, nested suites included, and none under a test', { meta: { steps: 6 } }, () => {
    const under = testsUnderOf({
      id: 'f',
      type: 'suite',
      tasks: [
        { id: 't1', type: 'test' },
        { id: 's', type: 'suite', tasks: [{ id: 't2', type: 'test' }] },
      ],
    })
    expect([...under]).toEqual([
      ['f', ['t1', 't2']],
      ['s', ['t2']],
    ])
  })

  it('lists no suite under a root that is a lone test', { meta: { steps: 1 } }, () => {
    expect([...testsUnderOf({ id: 't', type: 'test' })]).toEqual([])
  })
})

describe('creditedOf', () => {
  it('credits what a test reached outside any suite to that test alone', { meta: { steps: 1 } }, () => {
    const credited = creditedOf(new Map([[5, new Set(['t1'])]]), new Map())
    expect([...credited].map(([index, ids]) => [index, [...ids]])).toEqual([[5, ['t1']]])
  })

  it('credits what a suite hook reached to every test under that suite, keeping what a test reached itself', { meta: { steps: 2 } }, () => {
    const reached = new Map([
      [4, new Set(['f'])],
      [5, new Set(['t1'])],
    ])
    const credited = creditedOf(
      reached,
      new Map([
        ['f', ['t1', 't2']],
        ['s', ['t2']],
      ]),
    )
    expect([...credited].map(([index, ids]) => [index, [...ids]])).toEqual([
      [4, ['t1', 't2']],
      [5, ['t1']],
    ])
  })
})

describe('hookedOf', () => {
  const noted = (seen: string[], name: string): Noted => {
    // oxlint-disable-next-line no-void -- a hook answers nothing, and push answers a length.
    return (): void => void seen.push(name)
  }

  it('runs every before group outermost first before the body, so a test set up there judges on that setup', { meta: { steps: 16 } }, async () => {
    // Arrange
    const seen: string[] = []
    const hooks = { before: [[noted(seen, 'outer')], [noted(seen, 'inner')]], after: [], around: [] }

    // Act
    expect(await hookedOf({ sequence: 'stack', wraps: 'test', hooks, body: caughtOf(noted(seen, 'body')) })()).toBeNull()

    // Assert
    expect(seen).toEqual(['outer', 'inner', 'body'])
  })

  it('runs each after group last-registered first, then the cleanups before hooks returned, even when the body throws, so nothing leaks into the next rerun', { meta: { steps: 21 } }, async () => {
    // Arrange
    const seen: string[] = []
    const hooks = { before: [[(): Noted => noted(seen, 'cleanup')]], after: [[noted(seen, 'after 1'), noted(seen, 'after 2')], [noted(seen, 'outer after')]], around: [] }
    const body = caughtOf((): void => {
      throw new Error('caught')
    })

    // Act & Assert
    expect((await hookedOf({ sequence: 'stack', wraps: 'test', hooks, body })())?.message).toBe('caught')
    expect(seen).toEqual(['after 2', 'after 1', 'outer after', 'cleanup'])
  })

  it('runs after hooks and cleanups in registered order under the list sequence', { meta: { steps: 21 } }, async () => {
    // Arrange
    const seen: string[] = []
    const hooks = { before: [[(): Noted => noted(seen, 'cleanup 1'), (): Noted => noted(seen, 'cleanup 2')]], after: [[noted(seen, 'after 1'), noted(seen, 'after 2')]], around: [] }

    // Act
    expect(await hookedOf({ sequence: 'list', wraps: 'test', hooks, body: caughtOf(noted(seen, 'body')) })()).toBeNull()

    // Assert
    expect(seen).toEqual(['body', 'after 1', 'after 2', 'cleanup 1', 'cleanup 2'])
  })

  it("starts every hook of a group together under the parallel sequence, so one waiting on another's start still finishes", { meta: { steps: 24 } }, async () => {
    // Arrange
    let release = (): void => {}
    const started = new Promise<void>((resolve) => {
      release = resolve
    })
    const hooks = { before: [[async (): Promise<void> => await started, release]], after: [], around: [] }

    // Act & Assert
    expect(await hookedOf({ sequence: 'parallel', wraps: 'test', hooks, body: caughtOf(() => {}) })()).toBeNull()
  })

  it('wraps the hooks and body in each around hook, outermost first', { meta: { steps: 20 } }, async () => {
    // Arrange
    const seen: string[] = []
    const around = (name: string): Hooks['around'][number] => {
      return async (use: () => Promise<void>): Promise<void> => {
        seen.push(`${name} in`)
        await use()
        seen.push(`${name} out`)
      }
    }
    const hooks = { before: [[noted(seen, 'before')]], after: [[noted(seen, 'after')]], around: [around('outer'), around('inner')] }

    // Act
    expect(await hookedOf({ sequence: 'stack', wraps: 'test', hooks, body: caughtOf(noted(seen, 'body')) })()).toBeNull()

    // Assert
    expect(seen).toEqual(['outer in', 'inner in', 'before', 'body', 'after', 'inner out', 'outer out'])
  })

  it('fails a run whose around hook returns without calling its callback, as Vitest fails that test', { meta: { steps: 3 } }, async () => {
    // Arrange
    const hooks = { before: [], after: [], around: [(): void => {}] }

    // Act & Assert
    expect((await hookedOf({ sequence: 'stack', wraps: 'test', hooks, body: caughtOf(() => {}) })())?.message).toBe('The `runTest()` callback was not called in the `aroundEach` hook. Make sure to call `runTest()` to run the test.')
  })

  it('stops the rest of its kind at a throwing before hook and skips the body, still running the after hooks', { meta: { steps: 15 } }, async () => {
    // Arrange
    const seen: string[] = []
    const fail = (): void => {
      throw new Error('setup')
    }
    const hooks = { before: [[fail, noted(seen, 'outer second')], [noted(seen, 'inner')]], after: [[noted(seen, 'after')]], around: [] }

    // Act & Assert
    expect((await hookedOf({ sequence: 'stack', wraps: 'test', hooks, body: caughtOf(noted(seen, 'body')) })())?.message).toBe('setup')
    expect(seen).toEqual(['after'])
  })

  it('runs the cleanups of the before hooks that ran ahead of a throwing one, after the after hooks', { meta: { steps: 18 } }, async () => {
    // Arrange
    const seen: string[] = []
    const fail = (): void => {
      throw new Error('setup')
    }
    const hooks = { before: [[(): Noted => noted(seen, 'cleanup'), fail]], after: [[noted(seen, 'after')]], around: [] }

    // Act & Assert
    expect((await hookedOf({ sequence: 'stack', wraps: 'test', hooks, body: caughtOf(noted(seen, 'body')) })())?.message).toBe('setup')
    expect(seen).toEqual(['after', 'cleanup'])
  })

  it('runs the cleanups of the hooks that succeeded in a parallel group with a throwing one', { meta: { steps: 25 } }, async () => {
    // Arrange
    const seen: string[] = []
    const fail = (): void => {
      throw new Error('setup')
    }
    const hooks = { before: [[(): Noted => noted(seen, 'cleanup'), fail]], after: [], around: [] }

    // Act & Assert
    expect((await hookedOf({ sequence: 'parallel', wraps: 'test', hooks, body: caughtOf(noted(seen, 'body')) })())?.message).toBe('setup')
    expect(seen).toEqual(['cleanup'])
  })

  it('stops the rest of its kind at a throwing after hook and skips the cleanups before hooks returned', { meta: { steps: 13 } }, async () => {
    // Arrange
    const seen: string[] = []
    const fail = (): void => {
      throw new Error('teardown')
    }
    const hooks = { before: [[(): Noted => noted(seen, 'cleanup')]], after: [[fail], [noted(seen, 'outer after')]], around: [] }

    // Act & Assert
    expect((await hookedOf({ sequence: 'stack', wraps: 'test', hooks, body: caughtOf(noted(seen, 'body')) })())?.message).toBe('teardown')
    expect(seen).toEqual(['body'])
  })
})

describe('suitedOf', () => {
  it("closes each suite with its afterAll and then its own cleanups before moving outward, as Vitest's runSuite does", { meta: { steps: 35 } }, async () => {
    // Arrange
    const seen: string[] = []
    // oxlint-disable-next-line no-void -- a hook answers nothing, and push answers a length.
    const suiteOf = (name: string): Hooks => ({ before: [[(): Noted => (): void => void seen.push(`${name} cleanup`)]], after: [[(): void => void seen.push(`${name} afterAll`)]], around: [] })

    // Act
    // oxlint-disable-next-line no-void -- the body answers nothing, and push answers a length.
    expect(await suitedOf({ sequence: 'stack', suites: [suiteOf('outer'), suiteOf('inner')], body: caughtOf(() => void seen.push('body')) })()).toBeNull()

    // Assert
    expect(seen).toEqual(['body', 'inner afterAll', 'inner cleanup', 'outer afterAll', 'outer cleanup'])
  })
})

describe('backupRidersOf', () => {
  const answerSites = new Map([
    ['tell|src/rate.ts|rate|0|n > 10', new Set(['s'])],
    ['tell|src/rate.ts|rate|0|1', new Set(['t'])],
  ])
  const site = { key: 's', answerSites }
  const catcher = { key: 'c', ticks: 1, group: 'g1' }

  it("takes a backup only from outside the catcher's group", { meta: { steps: 3 } }, () => {
    const riders = Array.from(tests.values(), ({ key, ticks, group }) => ({ key, ticks, group, answers: [] }))
    expect(backupRidersOf({ riders, catcher, site }).map(({ key }) => key)).toEqual(['a'])
  })

  it('tries a test answering a question about this site first, then one answering another question, then any other', { meta: { steps: 14 } }, () => {
    const riders = [
      { key: 'c', ticks: 1, group: 'g1', answers: [] },
      { key: 'o', ticks: 2, group: 'g2', answers: [] },
      { key: 'p', ticks: 3, group: 'g3', answers: ['tell|src/rate.ts|rate|0|1'] },
      { key: 'q', ticks: 4, group: 'g4', answers: ['tell|src/rate.ts|rate|0|n > 10'] },
    ]
    expect(backupRidersOf({ riders, catcher, site }).map(({ key }) => key)).toEqual(['q', 'p', 'o'])
  })

  it('keeps a lone answering test as the backup, whichever question it answers', { meta: { steps: 2 } }, () => {
    const answering = (key: string, answers: string): string[] => backupRidersOf({ riders: [{ key, ticks: 2, group: 'g2', answers: [answers] }], catcher, site }).map((rider) => rider.key)
    expect([answering('p', 'tell|src/rate.ts|rate|0|1'), answering('q', 'tell|src/rate.ts|rate|0|n > 10')]).toEqual([['p'], ['q']])
  })
})

describe('shareOf', () => {
  it('gives each shard every count-th file from its own index, so every file goes to exactly one', { meta: { steps: 15 } }, () => {
    const files = ['a', 'b', 'c', 'd', 'e']
    expect([0, 1, 2].map((index) => shareOf(files, { index, count: 3 }))).toEqual([['a', 'd'], ['b', 'e'], ['c']])
  })
})

describe('answerSitesOf', () => {
  it('resolves each question a catch answers to its own site, telling two mutants of one code apart by occurrence', { meta: { steps: 181 } }, () => {
    // Arrange
    const tellOf = (key: string, replacement: string): SwitchInput => ({ index: 0, key, mutator: 'm', owner: 'f', code: 'x > 1', replacement, start: 0, line: 2 })
    const file = { path: 'a.ts', hash: 'h', points: [], switches: [tellOf('s1', 'x >= 1'), tellOf('s2', 'x < 1')], crushes: [], units: [], left: { excluded: 0, overlap: 0 } }

    // Act
    const answerSites = answerSitesOf([file])

    // Assert
    expect([answerSites.get('tell|a.ts|f|0|x > 1'), answerSites.get('tell|a.ts|f|1|x > 1'), answerSites.has('reach|a.ts|f|0|x > 1')]).toEqual([new Set(['s1']), new Set(['s2']), false])
  })
})

describe('groupOf', () => {
  it('groups a test under its outermost describe', { meta: { steps: 0 } }, () => {
    expect(groupOf('a.test.ts', ['sign'])).toBe('["a.test.ts","sign"]')
  })

  it('groups a test under no describe with every other such test of its file, so none of them is a backup for another', { meta: { steps: 0 } }, () => {
    expect(groupOf('a.test.ts', [])).toBe('["a.test.ts"]')
  })
})

describe('ridingSidesOf', () => {
  it('rides the side a forced value takes away', { meta: { steps: 6 } }, () => {
    expect([ridingSidesOf({ forced: false, skips: false }), ridingSidesOf({ forced: true, skips: false })]).toEqual([['true'], ['false']])
  })

  it('rides both sides when forcing skips work the test did, which a test on the kept side misses too', { meta: { steps: 4 } }, () => {
    expect(ridingSidesOf({ forced: true, skips: true })).toEqual(['false', 'true'])
  })

  it('rides a second pass when the loop is let through once', { meta: { steps: 1 } }, () => {
    expect(ridingSidesOf({ forced: 'once', skips: false })).toEqual(['repeat'])
  })
})

describe('idleConversionsOf', () => {
  const idleOf = (code: string, reruns: number, mutator = 'Coercion', status: 'caught' | 'survived' = 'survived'): string[] => [...idleConversionsOf([{ key: 's', mutator, code }], [{ verdicts: [{ key: 's', status, reruns }] }])]

  it('names a conversion that survived with no test rerun, since no call gave it another value', { meta: { steps: 0 } }, () => {
    expect([idleOf('Number(a)', 0), idleOf('String(a)', 0)]).toEqual([['s'], ['s']])
  })

  it('leaves a conversion that changed a value in some call, whose test reran, to be asked about', { meta: { steps: 0 } }, () => {
    expect([idleOf('Number(a)', 1), idleOf('Number(a)', 0, 'Coercion', 'caught')]).toEqual([[], []])
  })

  it('leaves a Boolean call and every other mutant to be asked about', { meta: { steps: 0 } }, () => {
    expect([idleOf('Boolean(a)', 0), idleOf('Number(a)', 0, 'NumberLiteral')]).toEqual([[], []])
  })
})

describe('mergedOf', () => {
  it('keeps the strongest verdict a site got from any file: caught, then survived, then unreached', { meta: { steps: 12 } }, () => {
    const merged = mergedOf([[{ key: 's', status: 'unreached', catcher: null, backup: null }], [{ key: 's', status: 'survived', catcher: null, backup: null }], [{ key: 's', status: 'caught', catcher: 't1', backup: null }]])
    expect(merged.get('s')).toEqual({ key: 's', status: 'caught', catcher: 't1', backup: null })
  })

  it("takes a backup from the next file that also caught the site when the catcher's file had none", { meta: { steps: 9 } }, () => {
    const merged = mergedOf([[{ key: 's', status: 'caught', catcher: 't1', backup: null }], [{ key: 's', status: 'caught', catcher: 't2', backup: 't3' }]])
    expect(merged.get('s')?.backup).toBe('t2')
  })

  it("merges every site of one file's run", { meta: { steps: 6 } }, () => {
    const merged = mergedOf([
      [
        { key: 'a', status: 'caught', catcher: 't1', backup: null },
        { key: 'b', status: 'survived', catcher: null, backup: null },
      ],
    ])
    expect([...merged.keys()]).toEqual(['a', 'b'])
  })

  it('keeps a survival with no backup when another file only survives it too', { meta: { steps: 9 } }, () => {
    const merged = mergedOf([[{ key: 's', status: 'survived', catcher: null, backup: null }], [{ key: 's', status: 'survived', catcher: null, backup: null }]])
    expect(merged.get('s')).toEqual({ key: 's', status: 'survived', catcher: null, backup: null })
  })

  it('takes no backup from a file that only reached the caught site', { meta: { steps: 9 } }, () => {
    const merged = mergedOf([[{ key: 's', status: 'caught', catcher: 't1', backup: null }], [{ key: 's', status: 'survived', catcher: null, backup: null }]])
    expect(merged.get('s')?.backup).toBeNull()
  })

  it("keeps the catcher's own backup over another file's catch", { meta: { steps: 9 } }, () => {
    const merged = mergedOf([[{ key: 's', status: 'caught', catcher: 't1', backup: 't9' }], [{ key: 's', status: 'caught', catcher: 't2', backup: null }]])
    expect(merged.get('s')?.backup).toBe('t9')
  })
})

const candidate = (key: string, point: number, start: number, end: number): Candidate => ({ key, point, forced: false, start, edits: [{ start, end }] })

describe('candidatesOf', () => {
  it('names every crush that fell alone and none held back, widest first', { meta: { steps: 17 } }, () => {
    const statusOf = new Map([
      ['narrow', 'survived'],
      ['wide', 'survived'],
      ['caught', 'caught'],
      ['held', 'survived'],
    ] as const)
    const crushes = [candidate('narrow', 1, 0, 2), candidate('wide', 2, 0, 9), candidate('caught', 3, 0, 9), candidate('held', 4, 0, 9)]
    expect(candidatesOf(crushes, statusOf, new Set(['held'])).map(({ key }) => key)).toEqual(['wide', 'narrow'])
  })

  it('keeps one crush per decision point, the widest, since two sides of one decision never fall together', { meta: { steps: 12 } }, () => {
    const statusOf = new Map([
      ['a', 'survived'],
      ['b', 'survived'],
    ] as const)
    expect(candidatesOf([candidate('a', 1, 0, 2), candidate('b', 1, 0, 5)], statusOf, new Set()).map(({ key }) => key)).toEqual(['b'])
  })
})

describe('heldAfter', () => {
  const statusOf = new Map([
    ['still', 'survived'],
    ['gone', 'caught'],
    ['new', 'survived'],
  ] as const)
  const basisOf = (key: string): string => (key === 'still' ? 'b1' : 'b2')

  it('keeps a hold while its crush still falls alone and what it rests on is unchanged, and adds what was dropped this run with the tests that held it', { meta: { steps: 7 } }, () => {
    const held = [
      { key: 'still', basis: 'b1', tests: ['t1'] },
      { key: 'gone', basis: 'b2', tests: [] },
    ]
    expect(heldAfter(held, [{ key: 'new', tests: ['t2'] }], statusOf, basisOf)).toEqual([
      { key: 'new', basis: 'b2', tests: ['t2'] },
      { key: 'still', basis: 'b1', tests: ['t1'] },
    ])
  })

  it('unions the tests of a crush dropped again while held, so no pillar is lost', { meta: { steps: 5 } }, () => {
    expect(heldAfter([{ key: 'still', basis: 'b1', tests: ['t1'] }], [{ key: 'still', tests: ['t2', 't1'] }], statusOf, basisOf)).toEqual([{ key: 'still', basis: 'b1', tests: ['t1', 't2'] }])
  })

  it('releases a hold once what it rests on has changed', { meta: { steps: 4 } }, () => {
    expect(heldAfter([{ key: 'still', basis: 'old', tests: ['t1'] }], [], statusOf, basisOf)).toEqual([])
  })
})

describe('candidatesHashOf', () => {
  const candidate = { key: 'k', point: 1, forced: true, start: 0, edits: [{ start: 0, end: 2 }] }

  it('names one candidate set alike however often it is read back', { meta: { steps: 0 } }, () => {
    expect(candidatesHashOf([candidate])).toBe(candidatesHashOf([{ ...candidate, edits: [{ start: 0, end: 2 }] }]))
  })

  it('names a set in another order or with another forced value apart', { meta: { steps: 0 } }, () => {
    const other = { ...candidate, key: 'l' }
    expect(new Set([candidatesHashOf([candidate, other]), candidatesHashOf([other, candidate]), candidatesHashOf([{ ...candidate, forced: 'once' as const }, other])]).size).toBe(3)
  })
})

describe('isRemovableOf', () => {
  it('counts only a test carrying answers as removable under answers', { meta: { steps: 4 } }, () => {
    expect([isRemovableOf({ answers: ['q'], keeps: null }, 'answers'), isRemovableOf({ answers: [], keeps: null }, 'answers')]).toEqual([true, false])
  })

  it('counts every test as removable under all', { meta: { steps: 2 } }, () => {
    expect(isRemovableOf({ answers: [], keeps: null }, 'all')).toBe(true)
  })

  it('counts no test with a reason to keep it as removable', { meta: { steps: 1 } }, () => {
    expect(isRemovableOf({ answers: ['q'], keeps: 'why' }, 'all')).toBe(false)
  })
})

describe('stalePartsOf', () => {
  const hashes = new Map([
    ['a.test.ts', 'ha'],
    ['b.test.ts', 'hb'],
    ['src/x.ts', 'hx'],
  ])
  const hashOf = (path: string): string | null => hashes.get(path) ?? null

  it('reruns nothing while every part matches the files it read', { meta: { steps: 4 } }, () => {
    const parts = [{ file: 'a.test.ts', hash: 'ha', reads: [{ path: 'src/x.ts', hash: 'hx' }] }]
    expect(stalePartsOf({ parts, testFiles: ['a.test.ts'], hashOf }).map(({ file }) => file)).toEqual([])
  })

  it('reruns a test file that has no part yet', { meta: { steps: 1 } }, () => {
    expect(stalePartsOf({ parts: [], testFiles: ['a.test.ts'], hashOf }).map(({ file }) => file)).toEqual(['a.test.ts'])
  })

  it('reruns a test file whose own text changed since its part', { meta: { steps: 4 } }, () => {
    expect(stalePartsOf({ parts: [{ file: 'a.test.ts', hash: 'old', reads: [] }], testFiles: ['a.test.ts'], hashOf }).map(({ file }) => file)).toEqual(['a.test.ts'])
  })

  it('reruns a test file that reached a changed source only through another file, since its part read that source', { meta: { steps: 5 } }, () => {
    const parts = [{ file: 'b.test.ts', hash: 'hb', reads: [{ path: 'src/x.ts', hash: 'old' }] }]
    expect(stalePartsOf({ parts, testFiles: ['b.test.ts'], hashOf }).map(({ file }) => file)).toEqual(['b.test.ts'])
  })

  it('reruns a test file whose part read a source since deleted', { meta: { steps: 5 } }, () => {
    const parts = [{ file: 'a.test.ts', hash: 'ha', reads: [{ path: 'src/gone.ts', hash: 'hg' }] }]
    expect(stalePartsOf({ parts, testFiles: ['a.test.ts'], hashOf }).map(({ file }) => file)).toEqual(['a.test.ts'])
  })

  it('names each changed or missing read of an otherwise unchanged test file', { meta: { steps: 7 } }, () => {
    const reads = [
      { path: 'src/x.ts', hash: 'old' },
      { path: 'src/gone.ts', hash: 'hg' },
    ]
    const parts = [{ file: 'a.test.ts', hash: 'ha', reads }]
    const stale = stalePartsOf({ parts, testFiles: ['a.test.ts'], hashOf })
    const changes = [
      { path: 'src/x.ts', reason: 'changed' },
      { path: 'src/gone.ts', reason: 'missing' },
    ]
    expect(stale).toEqual([{ file: 'a.test.ts', changes }])
  })
})

describe('testKeyOf', () => {
  it('numbers a repeated title from its second occurrence, since Vitest allows two tests one title', { meta: { steps: 4 } }, () => {
    const seen = new Map<string, number>()
    const file = 'a::b.test.ts'
    const name = { groups: ['outer > inner'], title: 'case' }
    const keys = [testKeyOf(file, name, seen), testKeyOf(file, name, seen), testKeyOf(file, { ...name, title: 'case #2' }, seen), testKeyOf(file, { ...name, groups: ['outer', 'inner'] }, seen)]
    expect(new Set(keys).size).toBe(4)
  })
})

describe('testFileOfKey', () => {
  it('reads the test file a test key names, whatever its groups and title hold', { meta: { steps: 1 } }, () => {
    const key = testKeyOf('src/a.test.ts', { groups: ['outer', 'src/b.test.ts'], title: 'case' }, new Map())
    expect(testFileOfKey(key)).toBe('src/a.test.ts')
  })
})

describe('runKeyOf', () => {
  it('keys code run while the file loads by the file alone', { meta: { steps: 0 } }, () => {
    expect(runKeyOf({ file: 'a.test.ts', titles: null })).toBe('["a.test.ts",null]')
  })

  it("keys code a file's own hooks run by the file", { meta: { steps: 0 } }, () => {
    expect(runKeyOf({ file: 'a.test.ts', titles: [] })).toBe('["a.test.ts",[]]')
  })

  it("keys code a suite's hooks run by the suite's titles", { meta: { steps: 0 } }, () => {
    expect(runKeyOf({ file: 'a.test.ts', titles: ['outer', 'inner'] })).toBe('["a.test.ts",["outer","inner"]]')
  })
})

describe('removableOf', () => {
  const testOf = (key: string, ticks = 1, passed = true, keeps: string | null = null, answers: string[] = ['q']): Tested => ({ key, passed, ticks, keeps, answers })
  const caught = (key: string, catcher: string, backup: string | null) => [key, { key, status: 'caught' as const, catcher, backup }] as const
  const survived = (key: string) => [key, { key, status: 'survived' as const, catcher: null, backup: null }] as const
  const noAnswers = { removableTests: 'answers' as const, liveQuestions: new Set<string>(), catchingTests: new Set<string>() }
  const keysOf = (input: Parameters<typeof removableOf>[0]): string[] => removableOf(input).map(({ key }) => key)

  it('keeps a catcher with no backup and asks about a catcher whose backup is kept', { meta: { steps: 38 } }, () => {
    const verdicts = new Map([caught('s1', 'a', null), caught('s2', 'b', 'a')])
    const reach = new Map([
      ['s1', new Set(['a'])],
      ['s2', new Set(['a', 'b'])],
    ])
    expect(keysOf({ tests: [testOf('a'), testOf('b')], reach, verdicts, holds: [], ...noAnswers })).toEqual(['b'])
  })

  it('keeps a catcher whose backup is itself asked about', { meta: { steps: 42 } }, () => {
    const verdicts = new Map([caught('s1', 'b', 'a'), caught('s2', 'a', 'b')])
    const reach = new Map([
      ['s1', new Set(['a', 'b'])],
      ['s2', new Set(['a', 'b'])],
    ])
    expect(keysOf({ tests: [testOf('a'), testOf('b')], reach, verdicts, holds: [], ...noAnswers })).toEqual(['a'])
  })

  it('keeps every test a hold names as its pillar', { meta: { steps: 25 } }, () => {
    const reach = new Map([['s1', new Set(['a', 'p'])]])
    expect(keysOf({ tests: [testOf('a'), testOf('p', 5)], reach, verdicts: new Map([survived('s1')]), holds: [{ key: 's1', basis: 'b', tests: ['p'] }], ...noAnswers })).toEqual(['a'])
  })

  it('keeps a test carrying a reason to keep it', { meta: { steps: 24 } }, () => {
    const reach = new Map([['s1', new Set(['a', 'k'])]])
    expect(keysOf({ tests: [testOf('a'), testOf('k', 5, true, 'guards a deep recursion')], reach, verdicts: new Map([caught('s1', 'a', null)]), holds: [], ...noAnswers })).toEqual([])
  })

  it('keeps the cheapest of the tests reaching a site no kept test reaches, so removing all asked tests leaves it reached', { meta: { steps: 26 } }, () => {
    const reach = new Map([['s1', new Set(['a', 'b'])]])
    expect(keysOf({ tests: [testOf('a', 3), testOf('b', 2)], reach, verdicts: new Map([survived('s1')]), holds: [], ...noAnswers })).toEqual(['a'])
  })

  it('asks nothing of a failing test and asks about a passing test reaching no site', { meta: { steps: 28 } }, () => {
    const reach = new Map([['s1', new Set(['a', 'f'])]])
    expect(keysOf({ tests: [testOf('a'), testOf('f', 1, false), testOf('n')], reach, verdicts: new Map([caught('s1', 'a', null)]), holds: [], ...noAnswers })).toEqual(['n'])
  })

  it('keeps a test answering no question when only answering tests are removable, and asks about it when all are', { meta: { steps: 71 } }, () => {
    const verdicts = new Map([caught('s1', 'b', 'a'), caught('s2', 'a', null)])
    const reach = new Map([
      ['s1', new Set(['a', 'b'])],
      ['s2', new Set(['a'])],
    ])
    const tests = [testOf('a'), testOf('b', 1, true, null, [])]
    const answers = { ...noAnswers, removableTests: 'answers' as const }
    const all = { ...noAnswers, removableTests: 'all' as const }
    expect([keysOf({ tests, reach, verdicts, holds: [], ...answers }), keysOf({ tests, reach, verdicts, holds: [], ...all })]).toEqual([[], ['b']])
  })

  it('protects a redundant first catcher while its answer names a live question', { meta: { steps: 73 } }, () => {
    const verdicts = new Map([caught('s1', 'b', 'a'), caught('s2', 'a', null)])
    const reach = new Map([
      ['s1', new Set(['a', 'b'])],
      ['s2', new Set(['a'])],
    ])
    const input = { reach, verdicts, holds: [], removableTests: 'answers' as const, liveQuestions: new Set(['q']), catchingTests: new Set(['a', 'b']) }
    const removed = (answers: string): string[] => keysOf({ ...input, tests: [testOf('a'), testOf('b', 1, true, null, [answers])] })

    expect([removed('q'), removed('stale')]).toEqual([[], ['b']])
  })

  it('protects a redundant backup catcher while its answer names a live question', { meta: { steps: 72 } }, () => {
    const verdicts = new Map([caught('s1', 'a', 'b'), caught('s2', 'a', null)])
    const reach = new Map([
      ['s1', new Set(['a', 'b'])],
      ['s2', new Set(['a'])],
    ])
    const input = { reach, verdicts, holds: [], removableTests: 'answers' as const, liveQuestions: new Set(['q']), catchingTests: new Set(['a', 'b']) }
    const removed = (answers: string): string[] => keysOf({ ...input, tests: [testOf('a'), testOf('b', 1, true, null, [answers])] })

    expect([removed('q'), removed('stale')]).toEqual([[], ['b']])
  })

  it('asks about a live answerer that catches nothing and holds nothing up', { meta: { steps: 28 } }, () => {
    const input = {
      reach: new Map([['s1', new Set(['a', 'b'])]]),
      verdicts: new Map([caught('s1', 'a', null)]),
      holds: [],
      liveQuestions: new Set(['q']),
      removableTests: 'answers' as const,
      catchingTests: new Set(['a']),
      tests: [testOf('a'), testOf('b')],
    }

    expect(keysOf(input)).toEqual(['b'])
  })

  it('keeps the cheapest reacher of a site, and of two alike the first by key', { meta: { steps: 61 } }, () => {
    const reach = new Map([
      ['s1', new Set(['b', 'a', 'c'])],
      ['s2', new Set(['y', 'x'])],
    ])
    const verdicts = new Map([survived('s1'), survived('s2')])
    expect(keysOf({ tests: [testOf('a', 2), testOf('b', 1), testOf('c', 1), testOf('x', 4), testOf('y', 4)], reach, verdicts, holds: [], ...noAnswers })).toEqual(['a', 'c', 'y'])
  })

  it('asks nothing of a site only failing tests reach', { meta: { steps: 9 } }, () => {
    const reach = new Map([['s1', new Set(['f'])]])
    expect(keysOf({ tests: [testOf('f', 1, false)], reach, verdicts: new Map([survived('s1')]), holds: [], ...noAnswers })).toEqual([])
  })

  it('names the tests also catching what a removable test catches, most first, and of two alike the first by key', { meta: { steps: 144 } }, () => {
    const verdicts = new Map([caught('s1', 'b', 'd'), caught('s2', 'b', 'c'), caught('s3', 'b', 'a'), caught('s4', 'b', 'c'), caught('s5', 'a', null), caught('s6', 'c', null), caught('s7', 'd', null)])
    const reach = new Map([...verdicts.keys()].map((key) => [key, new Set(['a', 'b', 'c', 'd'])]))
    expect(removableOf({ tests: [testOf('a'), testOf('b'), testOf('c'), testOf('d')], reach, verdicts, holds: [], ...noAnswers })).toEqual([
      {
        key: 'b',
        firsts: 4,
        backups: [
          { key: 'c', count: 2 },
          { key: 'a', count: 1 },
          { key: 'd', count: 1 },
        ],
      },
    ])
  })

  it('counts the changes a removable test catches first, by the test that also catches each', { meta: { steps: 93 } }, () => {
    const verdicts = new Map([caught('s1', 'b', 'a'), caught('s2', 'b', 'a'), caught('s3', 'b', 'c'), caught('s4', 'a', null), caught('s5', 'c', null)])
    const reach = new Map([...verdicts.keys()].map((key) => [key, new Set(['a', 'b', 'c'])]))
    expect(removableOf({ tests: [testOf('a'), testOf('b'), testOf('c')], reach, verdicts, holds: [], ...noAnswers })).toEqual([
      {
        key: 'b',
        firsts: 3,
        backups: [
          { key: 'a', count: 2 },
          { key: 'c', count: 1 },
        ],
      },
    ])
  })
})

describe('holdBasisOf', () => {
  it('changes when any source or test file changes, so an edit anywhere lifts every hold', { meta: { steps: 0 } }, () => {
    const sources = [{ path: 'a.ts', hash: '1' }]
    const tests = [{ file: 'a.test.ts', hash: '2' }]
    const before = holdBasisOf({ sources, tests })
    expect([holdBasisOf({ sources, tests }), holdBasisOf({ sources: [{ path: 'a.ts', hash: '3' }], tests }), holdBasisOf({ sources, tests: [{ file: 'a.test.ts', hash: '3' }] })].map((basis) => basis === before)).toEqual([
      true,
      false,
      false,
    ])
  })
})

describe('dropsAgree', () => {
  it('holds when every test file dropped the same crushes, whatever their order, since each file then passed exactly the applied set', { meta: { steps: 2 } }, () => {
    expect(dropsAgree([{ dropped: [{ key: 'x' }, { key: 'y' }] }, { dropped: [{ key: 'y' }, { key: 'x' }] }])).toBe(true)
  })

  it('fails when one file dropped a crush another kept', { meta: { steps: 2 } }, () => {
    expect(dropsAgree([{ dropped: [{ key: 'x' }] }, { dropped: [] }])).toBe(false)
  })
})

describe('unsettledTestsOf', () => {
  it('unsettles a test reaching a source with an open question, as a crush there that is survived and unheld always has', { meta: { steps: 6 } }, () => {
    const reach = new Map([
      ['a-site', new Set(['t', 'u'])],
      ['b-site', new Set(['u'])],
    ])
    const fileOfSite = new Map([
      ['a-site', 'a.ts'],
      ['b-site', 'b.ts'],
    ])
    expect([...unsettledTestsOf({ reach, fileOfSite, openFiles: new Set(['b.ts']) })]).toEqual(['u'])
  })

  it('unsettles no test when no source it reaches has an open question, and every test when each does', { meta: { steps: 7 } }, () => {
    const reach = new Map([['a-site', new Set(['t'])]])
    const fileOfSite = new Map([['a-site', 'a.ts']])
    expect([...unsettledTestsOf({ reach, fileOfSite, openFiles: new Set() })]).toEqual([])
    expect([...unsettledTestsOf({ reach, fileOfSite, openFiles: new Set(['a.ts']) })]).toEqual(['t'])
  })
})

describe('askedSideOf', () => {
  it('names the side a test must take for a dropped operand, the opposite of the value it is dropped to', { meta: { steps: 4 } }, () => {
    expect(askedSideOf({ forced: true, skips: false })).toBe('false')
  })

  it('names the side a force-fork crush removes', { meta: { steps: 4 } }, () => {
    expect(askedSideOf({ forced: false, skips: false })).toBe('true')
  })
})

describe('figuresOf', () => {
  const site = (key: string, status: FigureSite['status'], mutator = 'EqualityOperator', point = ''): FigureSite => ({ key, status, mutator, point })

  it('keeps outcome mutants out of the score and prints them as behavior cov apart', { meta: { steps: 28 } }, () => {
    const sites = [site('a', 'caught'), site('b', 'survived'), site('o', 'caught', 'Outcome'), site('p', 'survived', 'Outcome')]
    expect(figuresOf({ points: [], taken: new Set(), sites, justified: new Set() })).toBe('cov none · score 50%: 1 of 2 sites caught · behavior cov 50%: 1 of 2 outcomes checked')
  })

  it('counts only the true side of a fork whose false side no removal forces, as a loop body or a default', { meta: { steps: 10 } }, () => {
    const points = [
      { key: 'p', kind: 'forOf' },
      { key: 'q', kind: 'if' },
    ]
    expect(figuresOf({ points, taken: new Set([sideKeyOf('p', 'true'), sideKeyOf('q', 'true')]), sites: [], justified: new Set() })).toBe('cov 66%: 2 of 3 fork sides · score none')
  })

  it('counts a lone one-sided fork whose side ran as wholly covered, and a lone if no side of which ran as not at all', { meta: { steps: 13 } }, () => {
    const lone = figuresOf({ points: [{ key: 'p', kind: 'forOf' }], taken: new Set([sideKeyOf('p', 'true')]), sites: [], justified: new Set() })
    const untaken = figuresOf({ points: [{ key: 'q', kind: 'if' }], taken: new Set(), sites: [], justified: new Set() })
    expect([lone, untaken]).toEqual(['cov 100%: 1 of 1 fork sides · score none', 'cov 0%: 0 of 2 fork sides · score none'])
  })

  it("leaves a justified site out of the score, and its fork's sides out of cov", { meta: { steps: 14 } }, () => {
    const points = [{ key: 'p', kind: 'if' }]
    const sites = [site('a', 'caught'), site('j', 'survived', '', 'p')]
    expect(figuresOf({ points, taken: new Set(), sites, justified: new Set(['j']) })).toBe('cov none · score 100%: 1 of 1 sites caught')
  })

  it('prints none for a figure with nothing to measure, never 100%', { meta: { steps: 3 } }, () => {
    expect(figuresOf({ points: [], taken: new Set(), sites: [], justified: new Set() })).toBe('cov none · score none')
  })
})

describe('widthOf', () => {
  it('measures from the first edit start to the last edit end, whatever order the edits come in', { meta: { steps: 0 } }, () => {
    expect(
      widthOf({
        edits: [
          { start: 7, end: 9 },
          { start: 2, end: 4 },
        ],
      }),
    ).toBe(7)
  })
})

describe('pointKeyOf', () => {
  it('keeps a pipe in the path apart from one in the decision id', { meta: { steps: 0 } }, () => {
    expect(pointKeyOf('src/a.ts|if', 'f|a')).not.toBe(pointKeyOf('src/a.ts', 'if|f|a'))
  })
})

describe('ridingSidesOf more', () => {
  it('rides both sides of a test forced false that did work', { meta: { steps: 4 } }, () => {
    expect(ridingSidesOf({ forced: false, skips: true })).toEqual(['true', 'false'])
  })
})

describe('candidatesOf order', () => {
  it('orders crushes of one width by where they start', { meta: { steps: 12 } }, () => {
    const statusOf = new Map([
      ['late', 'survived'],
      ['early', 'survived'],
    ] as const)
    expect(candidatesOf([candidate('late', 1, 5, 7), candidate('early', 2, 1, 3)], statusOf, new Set()).map(({ key }) => key)).toEqual(['early', 'late'])
  })

  it('keeps crushes alike in width, start and key in the order they came', { meta: { steps: 12 } }, () => {
    const statusOf = new Map([['a', 'survived']] as const)
    expect(candidatesOf([candidate('a', 2, 4, 6), candidate('a', 1, 4, 6)], statusOf, new Set()).map(({ point }) => point)).toEqual([2, 1])
  })

  it('orders crushes of one width and start by key', { meta: { steps: 12 } }, () => {
    const statusOf = new Map([
      ['b', 'survived'],
      ['a', 'survived'],
    ] as const)
    expect(candidatesOf([candidate('b', 1, 4, 6), candidate('a', 2, 4, 6)], statusOf, new Set()).map(({ key }) => key)).toEqual(['a', 'b'])
  })
})

describe('dropsAgree keys', () => {
  it('tells two drops apart from one whose key joins them', { meta: { steps: 2 } }, () => {
    expect(dropsAgree([{ dropped: [{ key: 'a' }, { key: 'b' }] }, { dropped: [{ key: 'ab' }] }])).toBe(false)
  })
})

describe('holdBasisOf keys', () => {
  it('tells two files apart from one whose path joins them', { meta: { steps: 0 } }, () => {
    expect(
      holdBasisOf({
        sources: [
          { path: 'a', hash: '1' },
          { path: 'b', hash: '2' },
        ],
        tests: [],
      }) === holdBasisOf({ sources: [{ path: 'a:1|b', hash: '2' }], tests: [] }),
    ).toBe(false)
  })
})

describe('metaOf', () => {
  it('reads the count, reason, answer and keep a test states', { meta: { steps: 24 } }, () => {
    expect(metaOf({ steps: 0, stepsReason: 'walks a tree', answers: 'q', keeps: 'k' }).data).toEqual({ statedSteps: 0, stepsReason: 'walks a tree', answers: ['q'], keeps: 'k' })
  })

  it('reads none of them from a test that states none', { meta: { steps: 19 } }, () => {
    expect(metaOf({}).data).toEqual({ statedSteps: null, stepsReason: null, answers: [], keeps: null })
  })

  it('refuses a count that is no whole number of 0 or more, naming it', { meta: { steps: 18 } }, () => {
    expect([-1, 1.5, '3'].map((steps) => metaOf({ steps }).error?.message)).toEqual([
      'meta.steps must be a whole number of 0 or more, not -1',
      'meta.steps must be a whole number of 0 or more, not 1.5',
      'meta.steps must be a whole number of 0 or more, not "3"',
    ])
  })

  it('refuses a reason with no count beside it', { meta: { steps: 11 } }, () => {
    expect(metaOf({ stepsReason: 'walks a tree' }).error?.message).toBe('meta.stepsReason needs meta.steps, the count it explains, beside it')
  })

  it('refuses a reason that is no text', { meta: { steps: 9 } }, () => {
    expect(metaOf({ steps: 2, stepsReason: 2 }).error?.message).toBe('meta.stepsReason must be text, not 2')
  })

  it('refuses an answer or a keep that is not text, naming it', { meta: { steps: 34 } }, () => {
    expect([metaOf({ answers: 1 }).error?.message, metaOf({ keeps: 1 }).error?.message]).toEqual(['meta.answers must be a question id or a list of them, not 1', 'meta.keeps must be text, not 1'])
  })
})

describe('functionsOf', () => {
  // One test file's run where `key` entered `f` and took the true side of its decision, the test passing or not.
  const runOf = (key: string, passed: boolean, rerunFailing: string[] = []): Pick<Judged, 'entered' | 'hits' | 'tests' | 'rerunFailing'> => ({
    entered: [{ unit: '["src/f.ts","f"]', testKey: key }],
    hits: [{ siteKey: pointKeyOf(key, 'd'), side: 'true', testKey: key }],
    tests: [{ key, passed, failure: null, steps: 0, ticks: 0, ns: 0, answers: [], keeps: null, statedSteps: null, stepsReason: null, isSteady: true }],
    rerunFailing,
  })

  it('gathers the tests that entered each function across every test file', { meta: { steps: 15 } }, () => {
    expect([...functionsOf([], [runOf('a.test.ts::t', true), runOf('b.test.ts::t', true)]).enteredBy]).toEqual([['["src/f.ts","f"]', new Set(['a.test.ts::t', 'b.test.ts::t'])]])
  })

  it('counts a fork point taken only by a test whose baseline and unforced rerun both passed', { meta: { steps: 21 } }, () => {
    const runs = [runOf('a.test.ts::passes', true), runOf('a.test.ts::fails', false), runOf('a.test.ts::flaky', true, ['a.test.ts::flaky'])]
    expect([...functionsOf([], runs).taken]).toEqual([pointKeyOf('a.test.ts::passes', 'd')])
  })
})

describe('judgedSitesOf', () => {
  it('reads each planned site with its verdict, leaving a site no verdict names unreached', { meta: { steps: 8 } }, () => {
    // Arrange
    const tell = { index: 0, key: 's', mutator: 'm', owner: 'f', code: 'x > 1', replacement: 'x >= 1', start: 0, line: 2 }
    const crush = { key: 'c', crush: 'force-fork', decision: 'd', side: 'true', point: 0, start: 0, end: 1, forced: false, skips: false, owner: 'f', code: 'x > 1', edits: [], dedents: [], line: 2 }
    const file = { path: 'a.ts', hash: 'h', points: [], switches: [tell], crushes: [crush], units: [], left: { excluded: 0, overlap: 0 } }

    // Act
    const sites = judgedSitesOf([file], new Map([['s', { key: 's', status: 'caught' as const, catcher: 't', backup: null }]]))

    // Assert
    expect(sites.map(({ key, kind, side, status }) => [key, kind, side, status])).toEqual([
      ['s', 'tell', '', 'caught'],
      ['c', 'crush', 'true', 'unreached'],
    ])
  })
  it('reads a crush with its verdict and a switch no verdict names as unreached', { meta: { steps: 8 } }, () => {
    // Arrange
    const tell = { index: 0, key: 's', mutator: 'm', owner: 'f', code: 'x > 1', replacement: 'x >= 1', start: 0, line: 2 }
    const crush = { key: 'c', crush: 'force-fork', decision: 'd', side: 'true', point: 0, start: 0, end: 1, forced: true, skips: false, owner: 'f', code: 'x > 1', edits: [], dedents: [], line: 2 }
    const file = { path: 'a.ts', hash: 'h', points: [], switches: [tell], crushes: [crush], units: [], left: { excluded: 0, overlap: 0 } }

    // Act
    const sites = judgedSitesOf([file], new Map([['c', { key: 'c', status: 'survived' as const, catcher: null, backup: null }]]))

    // Assert
    expect(sites.map(({ key, replacement, side, status }) => [key, replacement, side, status])).toEqual([
      ['s', 'x >= 1', '', 'unreached'],
      ['c', '', 'false', 'survived'],
    ])
  })
})

describe('verdictBasesOf', () => {
  it('gathers only the reads of verdicts that touched each site', { meta: { steps: 12 } }, () => {
    // Arrange
    const runs = [
      { verdicts: [{ key: 's', readHash: 'b1' }] },
      { verdicts: [{ key: 's' }, { key: 'u' }] },
      {
        verdicts: [
          { key: 's', readHash: 'b2' },
          { key: 't', readHash: 'b2' },
        ],
      },
    ]

    // Act
    const bases = verdictBasesOf(runs)

    // Assert
    expect([...bases].map(([key, each]) => [key, [...each]])).toEqual([
      ['s', ['b1', 'b2']],
      ['t', ['b2']],
    ])
  })

  it('gathers no basis from a run whose verdicts read nothing', { meta: { steps: 3 } }, () => {
    expect([...verdictBasesOf([{ verdicts: [{ key: 's' }] }])]).toEqual([])
  })

  it("starts a site's basis from the first read that touched it", { meta: { steps: 4 } }, () => {
    expect([...verdictBasesOf([{ verdicts: [{ key: 's', readHash: 'b1' }] }])].map(([key, each]) => [key, [...each]])).toEqual([['s', ['b1']]])
  })
})

describe('timedOutPattern', () => {
  it('matches the error Vitest fails a test with once it runs past its timeout', { meta: { steps: 0 } }, () => {
    expect(timedOutPattern.test('Test timed out in 5000ms.\nIf this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout".')).toBe(true)
  })

  it('matches the error Vitest fails a hook with once it runs past its timeout', { meta: { steps: 0 } }, () => {
    expect(timedOutPattern.test('Hook timed out in 60ms.\nIf this is a long-running hook, pass a timeout value as the last argument or configure it globally with "hookTimeout".')).toBe(true)
  })

  it('leaves any other failure, as an assertion naming a timeout', { meta: { steps: 0 } }, () => {
    expect(['expected 1 to be 2', 'The test timed out in 5000ms'].map((message) => timedOutPattern.test(message))).toEqual([false, false])
  })
})

describe('fileFailureOf', () => {
  it('names why a file failed outside its tests, from the errors its suite hooks left', { meta: { steps: 7 } }, () => {
    expect(fileFailureOf({ type: 'suite', name: 'f', result: { errors: [{ message: 'afterAll threw' }, { message: 'again' }] } })).toBe('afterAll threw\nagain')
  })

  it('names the failure of a nested suite whose hook threw, leaving a failing test its own', { meta: { steps: 11 } }, () => {
    const inner = { type: 'suite', name: 'f', result: { errors: [{ message: 'inner afterAll' }] } }
    const failing = { type: 'test', name: 't', result: { errors: [{ message: 'a test failed' }] } }
    expect(fileFailureOf({ type: 'suite', name: 'f', tasks: [inner, failing] })).toBe('inner afterAll')
  })

  it('names a hook error with no message, which still fails its file', { meta: { steps: 6 } }, () => {
    expect(fileFailureOf({ type: 'suite', name: 'f', result: { errors: [{ message: '' }] } })).toBe('a suite hook threw with no message')
  })

  it('names no failure for a file whose hooks left no error', { meta: { steps: 6 } }, () => {
    expect(fileFailureOf({ type: 'suite', name: 'f', tasks: [{ type: 'test', name: 't' }] })).toBe(null)
  })
})

describe('runFailureOf', () => {
  it('names the tests a phase run failed, as a test failing only in the verify rerun', { meta: { steps: 23 } }, () => {
    const failing = { type: 'test', name: 'adds', result: { state: 'fail' } }
    const passing = { type: 'test', name: 'subtracts', result: { state: 'pass' } }
    expect(runFailureOf({ type: 'suite', name: 'f', tasks: [{ type: 'suite', name: 's', tasks: [failing, passing] }] })).toBe('failed: adds')
  })

  it('names a suite error ahead of the tests it failed', { meta: { steps: 13 } }, () => {
    const failing = { type: 'test', name: 'adds', result: { state: 'fail' } }
    expect(runFailureOf({ type: 'suite', name: 'f', result: { errors: [{ message: 'afterAll threw' }] }, tasks: [failing] })).toBe('afterAll threw')
  })

  it('names no failure for a run whose every test passed', { meta: { steps: 13 } }, () => {
    expect(runFailureOf({ type: 'suite', name: 'f', tasks: [{ type: 'test', name: 'adds', result: { state: 'pass' } }] })).toBe(null)
  })
})
