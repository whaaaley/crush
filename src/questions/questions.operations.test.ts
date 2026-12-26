import { assert, beforeAll, describe, expect, it } from 'vite-plus/test'
import { pathsOf } from '../graph/cfg/paths.ts'
import { certainReadsOf } from '../graph/symbols/reads.ts'
import { scanOf } from '../graph/symbols/file.testing.ts'
import { fileSymbolsOf, fileTreeOf } from '../graph/symbols/file.ts'
import { symbolGraphOf } from '../graph/symbols/symbols.ts'
import { type ReachNode, reachOf } from '../graph/unused/unused.ts'
import { planFileOf } from '../instrument/instrument.operations.ts'
import { mutationSettingsInput } from '../instrument/instrument.schema.ts'
import { judgedSitesOf, type Verdict } from '../judge/judge.operations.ts'
import { unitKeyOf } from '../record/record.operations.ts'
import { parsedOf } from '../utils/ast.testing.ts'
import { dataOf } from '../utils/safe.testing.ts'
import { itemAt } from '../utils/lookup.ts'
import {
  type AnswerEvidence,
  answerChoicesOf,
  answerProblemsOf,
  type Counted,
  findingCaughtOf,
  findingQuestionsOf,
  type Functions,
  generatedFolderPattern,
  type JudgedSite,
  pathQuestionsOf,
  questionsOf,
  quote,
  siteQuestionsOf,
  stepsQuestionsOf,
  testQuestionsOf,
  testedPatternsOf,
  unusedQuestionsOf,
} from './questions.operations.ts'

describe('Path questions', () => {
  it('notes the calls it left out for an argument crush could not copy, and adds no note when it left none out', { meta: { steps: 34 } }, () => {
    // Arrange
    const site = { siteKey: 'fork', file: 'a.ts', line: 1, function: 'f', code: 'x > 0' }

    // Act
    const [left, none] = [2, 0].map((uncompared) => pathQuestionsOf([{ ...site, uncompared }])[0]?.answers.at(-1))

    // Assert
    expect([left, none]).toEqual(['note: 2 calls passed an argument crush could not copy, so a no rests on calls it never compared', 'no: justify why the sides give the same result'])
  })
})

describe('quote', () => {
  it('fences code with one backtick more than its longest run, flattening its lines', { meta: { steps: 4 } }, () => {
    expect(quote('a `b`\n  c')).toBe('``a `b` c``')
  })

  it('pads code that starts or ends with a backtick', { meta: { steps: 3 } }, () => {
    expect(quote('`x`')).toBe('`` `x` ``')
  })
})

describe('questionsOf', () => {
  it('numbers distinct fields independently and escapes pipes and percent signs', { meta: { steps: 30 } }, () => {
    const item = { kind: 'tell' as const, file: 'a.ts', function: 'f|g', code: 'x || y % 2', replacement: '' }
    const other = { ...item, function: 'f', code: 'g|x || y % 2' }
    const ids = questionsOf([item, other]).map(({ id }) => id)
    expect(ids).toEqual(['tell|a.ts|f%7Cg|0|x %7C%7C y %25 2', 'tell|a.ts|f|0|g%7Cx %7C%7C y %25 2'])
  })

  it('asks a mutant that deletes its code to be told from its removal, naming no empty replacement', { meta: { steps: 15 } }, () => {
    const [question] = questionsOf([{ kind: 'tell', file: 'a.ts', function: 'f', code: 'return 1', replacement: '' }])
    expect([question?.ask, question?.answers]).toEqual(['Can any input tell `return 1` from its removal in `f`?', ['yes: add that input', 'no: remove it']])
  })

  it('numbers the same code asked twice in one function by occurrence', { meta: { steps: 46 } }, () => {
    const item = { kind: 'tell' as const, file: 'a.ts', function: 'f', code: 'x > 1', replacement: 'x >= 1' }
    expect(questionsOf([item, item]).map(({ id }) => id)).toEqual(['tell|a.ts|f|0|x > 1', 'tell|a.ts|f|1|x > 1'])
  })

  it('asks of the module when no function holds the code', { meta: { steps: 10 } }, () => {
    expect(questionsOf([{ kind: 'reach', file: 'a.ts', function: '', code: 'x', replacement: '' }])[0]?.ask).toBe('Can any input run `x` in the module?')
  })
})

// What every tell site below shares: its kind, mutator, file and function, with no side, point or crush.
const tellOf = { kind: 'tell' as const, mutator: 'EqualityOperator', file: 'a.ts', owner: 'f', side: '', point: '', crush: '' }

const siteOf = (key: string, status: JudgedSite['status'], code = 'x > 1'): JudgedSite => ({ ...tellOf, key, code, replacement: 'x >= 1', start: 0, line: 2, status })

// The evidence an answer is checked against: who caught and who reached each site, and no test entering any function.
const evidenceOf = (caughtBy = new Map<string, Set<string>>(), reachedBy = new Map<string, Set<string>>()): AnswerEvidence => ({ caughtBy, reachedBy, enteredFor: new Map() })

// Functions where a test that counts took the fork point `point`, so the function holding it ran.
const takingOf = (point: string): Functions => ({ named: new Set(), enteredBy: new Map(), taken: new Set([point]) })

// A caught site elsewhere in `f`, so `f` ran and a question about part of it asks of that part rather than whether `f` is called.
const ran = { ...siteOf('ran', 'caught', 'run()'), start: 90 }

describe('siteQuestionsOf', () => {
  const plannedSitesOf = (source: string, path = 'a.ts'): JudgedSite[] => {
    const parsed = parsedOf(source, path)
    const input = {
      path,
      hash: 'h',
      source,
      parsed,
      project: new Map([[path, parsed.program]]),
      forkPlugins: { plugins: [], resolve: (): null => null },
      mutation: mutationSettingsInput.parse({}),
      pointBase: 0,
      siteBase: 0,
      unitBase: 0,
      counters: 'counters',
    }
    const { data, error } = planFileOf(input)
    assert(data, error?.message)
    const { plan } = data
    const verdicts = new Map<string, Verdict>([
      ...plan.switches.map(({ key }): [string, Verdict] => [key, { key, status: 'caught', catcher: 'test', backup: null }]),
      ...plan.crushes.map(({ key }): [string, Verdict] => [key, { key, status: 'survived', catcher: null, backup: null }]),
    ])
    return judgedSitesOf([plan], verdicts)
  }

  const plannedQuestionsOf = (source: string): ReturnType<typeof siteQuestionsOf>['open'] => siteQuestionsOf(plannedSitesOf(source)).open

  it('offers short behavior answers for the multiline cache object and array', { meta: { steps: 7780, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
    const sites = plannedSitesOf(
      `function createCache(asList: boolean) {
  if (asList) return [
    'cache',
  ]
  return {
    get: async <T>(key: string): Promise<T | null> => null,
  }
}`,
      'src/cache.ts',
    ).filter(({ mutator, code }) => mutator === 'Outcome' && (code.startsWith('{') || code.startsWith('[')))
    const { all } = siteQuestionsOf(sites)
    const caughtBy = new Map(sites.map(({ key }) => [key, new Set(['returns null'])]))
    const choices = answerChoicesOf(new Set(['returns null']), all, evidenceOf(caughtBy))

    expect(choices.get('returns null')?.slice(1)).toEqual(['`answers: "behavior|src/cache.ts|createCache|0|createCache"`', '`answers: "behavior|src/cache.ts|createCache|1|createCache"`'])
  })

  it('shortens a multiline function body, nested block, and returned object', { meta: { steps: 9890, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
    const idsOf = (comment: string): string[] => {
      const sites = plannedSitesOf(`function f(x: number) {
  // ${comment}
  {
    x += 1
  }
  return {
    value: x,
  }
}`)
      const relevant = sites.filter(({ mutator }) => mutator === 'BlockStatement' || mutator === 'ObjectLiteral')
      return siteQuestionsOf(relevant)
        .all.filter(({ kind }) => kind === 'tell')
        .map(({ id }) => id)
    }

    const original = idsOf('First comment')
    const edited = idsOf('A different comment')

    expect(original).toEqual(['tell|a.ts|f|0|f', 'tell|a.ts|f|1|f', 'tell|a.ts|f|2|f'])
    expect(edited).toEqual(original)
  })

  const crushOf = (key: string, crush: string, decision: string, code: string, side: string): JudgedSite => ({
    ...siteOf(key, 'survived', code),
    kind: 'crush',
    mutator: '',
    replacement: '',
    side,
    point: `a.ts|${decision}|f|${code}|0`,
    crush,
  })

  it('asks whether the loop needs a second pass when only limiting it to one pass survives', { meta: { steps: 297 } }, () => {
    const sites: JudgedSite[] = [
      { ...crushOf('t', 'force-fork', 'for', 'n > shallowest', 'false'), status: 'caught' },
      { ...crushOf('f', 'force-fork', 'for', 'n > shallowest', 'true'), status: 'caught' },
      crushOf('once', 'loop-once', 'for', 'n > shallowest', 'repeat'),
    ]
    const { open } = siteQuestionsOf(sites)
    expect(open.map(({ id, ask, answers, sites: asked }) => [id, ask, answers, asked])).toEqual([
      ['crush|a.ts|f|2|n > shallowest', 'Does any input need a second pass through the loop on `n > shallowest` in `f`?', ['yes: add that input', 'no: limit the loop to one pass'], ['once']],
    ])
  })

  it('asks which result a forced test can always give, keeping the two changes distinct', { meta: { steps: 289 } }, () => {
    const { open } = siteQuestionsOf([crushOf('t', 'force-fork', 'if', 'x > 1', 'false'), crushOf('f', 'force-fork', 'if', 'x > 1', 'true')])
    expect(open.map(({ ask, answers }) => [ask, answers])).toEqual([
      ['Can any input tell when `x > 1` is always true in `f`?', ['yes: add that input', 'no: treat it as always true']],
      ['Can any input tell when `x > 1` is always false in `f`?', ['yes: add that input', 'no: treat it as always false']],
    ])
  })

  it('asks whether the right operand always or never runs', { meta: { steps: 3734, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
    const open = plannedQuestionsOf('const f = (x?: number): number => x ?? 2')
    expect(open.map(({ id, ask, answers }) => [id, ask, answers])).toEqual([
      ['crush|a.ts|f|0|2', 'Can any input tell if `x ?? 2` in `f` never evaluates its right operand?', ['yes: add that input', 'no: never evaluate the right operand']],
      ['crush|a.ts|f|0|x', 'Can any input tell if `x ?? 2` in `f` always evaluates its right operand?', ['yes: add that input', 'no: always evaluate the right operand']],
    ])
  })

  it('keeps the short-circuit expression and its owner containing a pipe', { meta: { steps: 5792, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
    const open = plannedQuestionsOf("const namespace: Record<string, (x?: number) => number> = {}\nnamespace['a|b'] = (x) => x ?? 2")
    expect(open.filter(({ kind }) => kind === 'crush').map(({ ask, answers }) => [ask, answers])).toEqual([
      ["Can any input tell if `x ?? 2` in `namespace['a|b']` never evaluates its right operand?", ['yes: add that input', 'no: never evaluate the right operand']],
      ["Can any input tell if `x ?? 2` in `namespace['a|b']` always evaluates its right operand?", ['yes: add that input', 'no: always evaluate the right operand']],
    ])
  })

  it('asks whether a logical assignment always or never writes', { meta: { steps: 4720, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
    const open = plannedQuestionsOf('const f = (obj: { n?: number }): number => obj.n ??= 2')
    expect(open.map(({ id, ask, answers }) => [id, ask, answers])).toEqual([
      ['crush|a.ts|f|0|obj.n ??= 2', 'Can any input tell if `obj.n ??= 2` in `f` never writes?', ['yes: add that input', 'no: omit the write']],
      ['crush|a.ts|f|1|obj.n ??= 2', 'Can any input tell if `obj.n ??= 2` in `f` always writes?', ['yes: add that input', 'no: always assign']],
    ])
  })

  it('asks about a callback always returning the forced value', { meta: { steps: 168 } }, () => {
    const { open } = siteQuestionsOf([crushOf('c', 'callback', 'callback', '{ return check(x) }', 'false')])
    expect(open.map(({ id, ask, answers }) => [id, ask, answers])).toEqual([
      ['crush|a.ts|f|0|{ return check(x) }', 'Can any input tell when the callback with body `{ return check(x) }` in `f` always returns true?', ['yes: add that input', 'no: always return true']],
    ])
  })

  it('asks about the default of a binding, keeping the binding itself', { meta: { steps: 169 } }, () => {
    const { open } = siteQuestionsOf([crushOf('d', 'default-value', 'valueDefault', 'x = 1', 'true')])
    expect(open.map(({ ask, answers }) => [ask, answers])).toEqual([['Can any input tell when `x = 1` has no default in `f`?', ['yes: add that input', 'no: drop the default']]])
  })

  it('asks about removing an optional check or always short-circuiting the chain', { meta: { steps: 4292, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
    const open = plannedQuestionsOf('const f = (x?: { y: number }): number | undefined => x?.y')
    expect(open.map(({ ask, answers }) => [ask, answers])).toEqual([
      ['Can any input tell when `?.` in `f` always continues the chain?', ['yes: add that input', 'no: make the link non-optional']],
      ['Can any input tell when `x?.y` in `f` always short-circuits?', ['yes: add that input', 'no: always short-circuit the chain']],
    ])
  })

  it("keeps every open question's id when another one closes", { meta: { steps: 425 } }, () => {
    const before = siteQuestionsOf([siteOf('s1', 'survived'), { ...siteOf('s2', 'survived'), start: 10 }]).open.map(({ id }) => id)
    const after = siteQuestionsOf([siteOf('s1', 'caught'), { ...siteOf('s2', 'survived'), start: 10 }]).open.map(({ id }) => id)
    expect(after).toEqual([before[1]])
  })

  it("keeps a matter question's id when an earlier one asking of the same code closes", { meta: { steps: 750 } }, () => {
    // Arrange
    const forced = (key: string, replacement: string, start: number, status: JudgedSite['status']): JudgedSite => ({ ...siteOf(key, status), mutator: 'ConditionalExpression', replacement: `(${replacement})`, start })
    const pairsOf = (status: JudgedSite['status']): JudgedSite[] => [forced('t1', 'true', 0, status), forced('f1', 'false', 0, status), forced('t2', 'true', 10, 'survived'), forced('f2', 'false', 10, 'survived')]

    // Act
    const before = siteQuestionsOf(pairsOf('survived')).open.map(({ id }) => id)
    const after = siteQuestionsOf(pairsOf('caught')).open.map(({ id }) => id)

    // Assert
    expect(after).toEqual([before[1]])
  })

  it('keeps one question of two sites asking the very same thing, naming both, whichever of them closes', { meta: { steps: 178 } }, () => {
    const sitesOf = (status: JudgedSite['status']): JudgedSite[] => [siteOf('s1', status), siteOf('s2', 'survived')]
    const pick = ({ id, sites }: { id: string; sites: string[] }): [string, string[]] => [id, sites]
    const { all, open } = siteQuestionsOf(sitesOf('caught'))
    expect([open.map(pick), all.filter(({ kind }) => kind === 'tell').map(pick)]).toEqual([[['tell|a.ts|f|0|x > 1', ['s1', 's2']]], [['tell|a.ts|f|0|x > 1', ['s1', 's2']]]])
  })

  it('asks nothing of whether a function is called once a function it makes ran, as calling it ran its own code', { meta: { steps: 241 } }, () => {
    const sites = [
      { ...siteOf('o', 'unreached', "throw new Error('no')"), owner: 'outer' },
      { ...siteOf('i', 'caught', 'n * 2'), owner: 'outer.inner', start: 30 },
    ]
    expect(siteQuestionsOf(sites, new Set(), new Set(), { named: new Set(['["a.ts","outer"]']), enteredBy: new Map(), taken: new Set() }).open.filter(({ kind }) => kind === 'call')).toEqual([])
  })

  it('asks nothing of whether a function is called once a run entered it, though no site in it was reached', { meta: { steps: 131 } }, () => {
    const sites = [{ ...siteOf('o', 'unreached', "throw new Error('dead')"), owner: 'outer' }]
    const functions = { named: new Set(['["a.ts","outer"]']), enteredBy: new Map([['["a.ts","outer"]', new Set(['t'])]]), taken: new Set<string>() }
    expect(siteQuestionsOf(sites, new Set(), new Set(), functions).open.filter(({ kind }) => kind === 'call')).toEqual([])
  })

  it('accepts a test that entered a function as answering its call question, though it reached none of its sites', { meta: { steps: 136 } }, () => {
    const sites = [{ ...siteOf('o', 'unreached', "throw new Error('dead')"), owner: 'outer' }]
    const functions = { named: new Set(['["a.ts","outer"]']), enteredBy: new Map([['["a.ts","outer"]', new Set(['t'])]]), taken: new Set<string>() }
    const { all, enteredFor } = siteQuestionsOf(sites, new Set(), new Set(), functions)
    expect(answerProblemsOf([{ test: 't', id: 'call|a.ts|outer|0|outer' }], all, { ...evidenceOf(), enteredFor })).toEqual([])
  })

  it('refuses a test that entered a function as answering a question of one of its spans, which it must reach', { meta: { steps: 138 } }, () => {
    const sites = [{ ...siteOf('o', 'unreached', "throw new Error('dead')"), owner: 'outer' }]
    const functions = { named: new Set(['["a.ts","outer"]']), enteredBy: new Map([['["a.ts","outer"]', new Set(['t'])]]), taken: new Set<string>() }
    const { all, enteredFor } = siteQuestionsOf(sites, new Set(), new Set(), functions)
    const id = "reach|a.ts|outer|0|throw new Error('dead')"
    expect(answerProblemsOf([{ test: 't', id }], all, { ...evidenceOf(), enteredFor })).toEqual([{ test: 't', id, problem: 'does not reach the code it answers for' }])
  })

  it('asks whether a function is called though a test took a fork point in it, when only a test that failed took it', { meta: { steps: 123 } }, () => {
    // Arrange
    const sites = [{ ...siteOf('o', 'unreached'), owner: 'failedOnly', point: 'a.ts|if|failedOnly|x > 1|0' }]
    const functions = { named: new Set(['["a.ts","failedOnly"]']), enteredBy: new Map<string, Set<string>>(), taken: new Set<string>() }

    // Act
    const { open } = siteQuestionsOf(sites, new Set(), new Set(['a.ts|if|failedOnly|x > 1|0']), functions)

    // Assert
    expect(open.filter(({ kind }) => kind === 'call').map(({ id }) => id)).toEqual(['call|a.ts|failedOnly|0|failedOnly'])
  })

  it('asks nothing of whether an unexported helper is called once a run entered it, as a call through an exported wrapper does', { meta: { steps: 131 } }, () => {
    const sites = [{ ...siteOf('h', 'unreached', "throw new Error('dead')"), owner: 'helper' }]
    const functions = { named: new Set(['["a.ts","helper"]']), enteredBy: new Map([['["a.ts","helper"]', new Set(['t'])]]), taken: new Set<string>() }
    expect(siteQuestionsOf(sites, new Set(), new Set(), functions).open.filter(({ kind }) => kind === 'call')).toEqual([])
  })

  it('asks whether a method no test called is called, never whether its class is, since a class holds a method without calling it', { meta: { steps: 129 } }, () => {
    const sites = [{ ...siteOf('m', 'unreached', 'n * 2'), owner: 'C.check' }]
    const functions = { named: new Set(['["a.ts","C.check"]']), enteredBy: new Map<string, Set<string>>(), taken: new Set<string>() }
    const { open } = siteQuestionsOf(sites, new Set(), new Set(), functions)
    expect(open.filter(({ kind }) => kind === 'call').map(({ id }) => id)).toEqual(['call|a.ts|C.check|0|C.check'])
  })

  it('asks once whether any input runs a span every site on it left unreached', { meta: { steps: 263 } }, () => {
    const { open } = siteQuestionsOf([ran, siteOf('s1', 'unreached'), siteOf('s2', 'unreached')])
    expect(open.map(({ id, sites }) => [id, sites])).toEqual([['reach|a.ts|f|0|x > 1', ['s1', 's2']]])
  })

  it('asks which side of a fork no test takes, not whether its code runs, when other sites on it are reached', { meta: { steps: 215 } }, () => {
    const untaken: JudgedSite = { key: 'c', kind: 'crush', mutator: '', file: 'a.ts', owner: 'f', code: 'x > 1', replacement: '', side: 'false', start: 0, line: 2, status: 'unreached', point: '', crush: '' }
    const { open } = siteQuestionsOf([siteOf('s1', 'caught'), untaken])
    expect(open.map(({ id, ask }) => [id, ask])).toEqual([['side|a.ts|f|0|x > 1', 'Can any input make `x > 1` false in `f`?']])
  })

  it('asks whether code runs, not which side, when no site on it is reached', { meta: { steps: 296 } }, () => {
    const untaken: JudgedSite = { key: 'c', kind: 'crush', mutator: '', file: 'a.ts', owner: 'f', code: 'x > 1', replacement: '', side: 'false', start: 0, line: 2, status: 'unreached', point: '', crush: '' }
    const { open } = siteQuestionsOf([ran, siteOf('s1', 'unreached'), untaken])
    expect(open.map(({ id }) => id)).toEqual(['reach|a.ts|f|0|x > 1'])
  })

  it.each(['true', 'false'])('folds test and operand mutants and dead code under a missing %s fork side', { meta: { steps: 656 } }, (side) => {
    const condition = { ...siteOf('condition', 'survived', 'a && b'), start: 10 }
    const operand = { ...siteOf('operand', 'survived', 'b'), start: 15 }
    const drop = { ...crushOf('drop', 'drop-operand', 'operand', operand.code, 'false'), start: operand.start, status: 'caught' as const }
    const dead = { ...siteOf('dead', 'unreached', 'dead()'), start: 24 }
    const reached = { ...siteOf('reached', 'survived', 'live()'), start: 40 }
    const missingSide = { ...crushOf('side', 'force-fork', 'if', condition.code, side), start: 10, status: 'unreached' as const, edits: [{ start: 20, end: 36 }] }

    const { all, open } = siteQuestionsOf([condition, operand, drop, dead, reached, missingSide])

    expect(open.map(({ sites }) => sites)).toEqual([['reached'], ['side']])
    expect(all).toContainEqual(expect.objectContaining({ kind: 'tell', sites: ['operand'] }))
  })

  it.each(['true', 'false'])('folds test and operand mutants under a surviving %s force-fork question', { meta: { steps: 829 } }, (side) => {
    const condition = { ...siteOf('condition', 'survived', 'a && b'), start: 10 }
    const operand = { ...siteOf('operand', 'survived', 'b'), start: 15 }
    const drop = { ...crushOf('drop', 'drop-operand', 'operand', operand.code, 'false'), start: operand.start, status: 'caught' as const }
    const survived = { ...crushOf('fork', 'force-fork', 'if', condition.code, side), start: 10 }

    const { open } = siteQuestionsOf([condition, operand, drop, survived])

    expect(open.map(({ sites }) => sites)).toEqual([['fork']])
    const caught = { ...survived, status: 'caught' as const }
    expect(siteQuestionsOf([condition, operand, drop, caught]).open.map(({ sites }) => sites)).toEqual([['condition'], ['operand']])
  })

  describe('code an open removal would take away', () => {
    // Every site of a source left as survived, but for the crushes named by the code and side they ask of, which a test caught.
    const survivedSitesOf = (source: string, caught: [code: string, side: string][] = []): JudgedSite[] =>
      plannedSitesOf(source).map((site) => Object.assign(site, { status: site.kind === 'crush' && caught.some(([code, side]) => site.code === code && site.side === side) ? ('caught' as const) : ('survived' as const) }))
    const idsOf = (questions: { id: string }[]): string[] => questions.map(({ id }) => id)

    const listed = "const f = ([first = 'a']: string[]): number => first.length"
    const removal = "crush|a.ts|f|0|first = 'a'"
    const inside = "tell|a.ts|f|0|'a'"

    it('asks nothing more about the value of a default it asks to drop', { meta: { steps: 4396, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
      const ids = idsOf(siteQuestionsOf(survivedSitesOf(listed)).open)
      expect([ids.includes(removal), ids.includes(inside)]).toEqual([true, false])
    })

    it('asks about the value once a test caught the removal', { meta: { steps: 4347, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
      const ids = idsOf(siteQuestionsOf(survivedSitesOf(listed, [["first = 'a'", 'true']])).open)
      expect([ids.includes(removal), ids.includes(inside)]).toEqual([false, true])
    })

    it('asks about the value once a justification keeps the default', { meta: { steps: 4463, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
      expect(idsOf(siteQuestionsOf(survivedSitesOf(listed)).openWith(new Set([removal])))).toContain(inside)
    })

    it('asks about the value when the removal is held back', { meta: { steps: 4346, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
      const sites = survivedSitesOf(listed)
      const held = new Set(sites.filter(({ crush }) => crush === 'default-value').map(({ key }) => key))
      expect(idsOf(siteQuestionsOf(sites, held).open)).toContain(inside)
    })

    it('asks nothing about a branch it asks to remove, a removal inside it included', { meta: { steps: 6132, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
      const ids = idsOf(siteQuestionsOf(survivedSitesOf('const f = (on: boolean, x?: number): number => on ? (x ?? 2) : 5', [['on', 'false']])).open)
      expect(ids.toSorted()).toEqual(['behavior|a.ts|f|0|5', 'crush|a.ts|f|1|on', 'tell|a.ts|f|0|5', 'tell|a.ts|f|0|on ? (x ?? 2) : 5'])
    })

    it('asks about the branch a removal leaves standing, and nothing about the other', { meta: { steps: 6123, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
      const ids = idsOf(siteQuestionsOf(survivedSitesOf('const f = (on: boolean, x?: number): number => on ? (x ?? 2) : 5', [['on', 'true']])).open)
      expect(ids.toSorted()).toEqual(['behavior|a.ts|f|0|x ?? 2', 'crush|a.ts|f|0|2', 'crush|a.ts|f|0|on', 'crush|a.ts|f|0|x', 'tell|a.ts|f|0|on ? (x ?? 2) : 5'])
    })

    it('keeps the questions about a binding whose default it asks to drop', { meta: { steps: 4931, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
      const ids = idsOf(siteQuestionsOf(survivedSitesOf('const f = ({ size = 3 } = {}): number => size')).open)
      expect(ids.toSorted()).toEqual(['behavior|a.ts|f|0|size', 'crush|a.ts|f|0|size = 3', 'crush|a.ts|f|0|{ size = 3 } = {}', 'tell|a.ts|f|0|size'])
    })

    it('asks nothing about a dropped value whose text the binding left standing happens to hold', { meta: { steps: 3339, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
      const ids = idsOf(siteQuestionsOf(survivedSitesOf('const f = (x1 = 1): number => x1')).open)
      expect(ids.toSorted()).toEqual(['behavior|a.ts|f|0|x1', 'crush|a.ts|f|0|x1 = 1', 'tell|a.ts|f|0|x1'])
    })

    it('keeps the question of two removals that take away the same code', { meta: { steps: 5389, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
      const { open } = siteQuestionsOf(survivedSitesOf('const f = (x?: { y?: { z: number } }): number | undefined => x?.y?.z').filter(({ crush, code }) => crush === 'optional-chain' && code !== '?.'))
      expect(open.map(({ sites }) => sites.length)).toEqual([2])
    })

    it('keeps the questions about a call a short-circuited chain still makes', { meta: { steps: 31819, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
      const chains = ['=> g(x ?? 3)?.y', '=> { g(x ?? 3)?.y }', '=> (g(x ?? 3))?.y', '=> (/* g(x ?? 3) */ g(x ?? 3))?.y', '=> g(x)?.y(x ?? 3)']
      const asked = chains.map((chain) => idsOf(siteQuestionsOf(survivedSitesOf(`const f = (g: Maker, x?: number) ${chain}`)).open).filter((id) => id === 'crush|a.ts|f|0|3'))
      expect(asked).toEqual([['crush|a.ts|f|0|3'], ['crush|a.ts|f|0|3'], ['crush|a.ts|f|0|3'], ['crush|a.ts|f|0|3'], []])
    })

    it('keeps the questions about the last code of what a short-circuited chain still runs', { meta: { steps: 6469, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
      const ids = idsOf(siteQuestionsOf(survivedSitesOf('const f = (g: () => Point, p?: Point): number | undefined => (p ?? g())?.y')).open)
      expect(ids).toContain('crush|a.ts|f|0|g()')
    })

    it('keeps the questions about what a loop limited to one pass reads', { meta: { steps: 8919, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
      const source = "const f = (use: (x: string) => void): void => { for (const x of ['a']) { if (x) continue; use(x) } }"
      const { open } = siteQuestionsOf(survivedSitesOf(source).filter(({ kind, crush }) => kind === 'tell' || crush === 'loop-once'))
      expect(idsOf(open)).toContain("tell|a.ts|f|0|'a'")
    })
  })

  it('keeps a mutant question beside an open non-force-fork side', { meta: { steps: 236 } }, () => {
    const mutant = siteOf('mutant', 'survived')
    const side = { ...crushOf('side', 'default-value', 'valueDefault', mutant.code, 'false'), status: 'unreached' as const }

    const { open } = siteQuestionsOf([mutant, side])

    expect(open.map(({ kind }) => kind)).toEqual(['tell', 'side'])
  })

  it('asks no repeat question of a loop that only entered its body once', { meta: { steps: 321 } }, () => {
    // Arrange
    const once: JudgedSite = { key: 'c', kind: 'crush', mutator: '', file: 'a.ts', owner: 'f', code: 'xs', replacement: '', side: 'repeat', start: 0, line: 2, status: 'unreached', point: 'a.ts|forOf|f|xs|0', crush: 'loop-once' }

    // Act
    const { open } = siteQuestionsOf([once], new Set(), new Set(['a.ts|forOf|f|xs|0']), takingOf('a.ts|forOf|f|xs|0'))

    // Assert
    expect(open).toEqual([])
    expect(siteQuestionsOf([ran, once]).open.map(({ kind }) => kind)).toEqual(['reach'])
  })

  it('asks for the side of a dropped operand no test takes, once a test took its operand either way', { meta: { steps: 162 } }, () => {
    // Arrange
    const dropped: JudgedSite = { key: 'c', kind: 'crush', mutator: '', file: 'a.ts', owner: 'f', code: 'b', replacement: '', side: 'false', start: 0, line: 2, status: 'unreached', point: 'a.ts|operand|f|b|0', crush: 'drop-operand' }

    // Act
    const { open } = siteQuestionsOf([dropped], new Set(), new Set(['a.ts|operand|f|b|0']), takingOf('a.ts|operand|f|b|0'))

    // Assert
    expect(open.map(({ id, ask }) => [id, ask])).toEqual([['side|a.ts|f|0|b', 'Can any input make `b` false in `f`?']])
  })

  it('asks whether a forced fork side runs, not for that side, when only its fork point was taken', { meta: { steps: 162 } }, () => {
    // Arrange
    const forced: JudgedSite = { key: 'c', kind: 'crush', mutator: '', file: 'a.ts', owner: 'f', code: 'x > 1', replacement: '', side: 'false', start: 0, line: 2, status: 'unreached', point: 'a.ts|if|f|x > 1|0', crush: 'force-fork' }

    // Act
    const { open } = siteQuestionsOf([forced], new Set(), new Set(['a.ts|if|f|x > 1|0']), takingOf('a.ts|if|f|x > 1|0'))

    // Assert
    expect(open.map(({ id }) => id)).toEqual(['reach|a.ts|f|0|x > 1'])
  })

  it('asks whether code runs of a fork side alone on a span nothing ran', { meta: { steps: 241 } }, () => {
    const untaken: JudgedSite = { key: 'c', kind: 'crush', mutator: '', file: 'a.ts', owner: 'f', code: 'x > 1', replacement: '', side: 'false', start: 0, line: 2, status: 'unreached', point: '', crush: '' }
    expect(siteQuestionsOf([ran, untaken]).open.map(({ id }) => id)).toEqual(['reach|a.ts|f|0|x > 1'])
  })

  it('asks nothing of a crush held back, since a test fails with it forced alongside the others', { meta: { steps: 104 } }, () => {
    expect(siteQuestionsOf([siteOf('s1', 'survived')], new Set(['s1'])).open).toEqual([])
  })

  it('asks nothing of a caught site', { meta: { steps: 105 } }, () => {
    expect(siteQuestionsOf([siteOf('s1', 'caught')]).open).toEqual([])
  })

  it('asks once whether any input calls a function every site of which no test reached, rather than once per span inside it', { meta: { steps: 308 } }, () => {
    // Arrange
    const sites = [siteOf('s1', 'caught'), { ...siteOf('g1', 'unreached', 'a'), owner: 'g', start: 20 }, { ...siteOf('g2', 'unreached', 'b'), owner: 'g', start: 30 }]

    // Act
    const { open } = siteQuestionsOf(sites)

    // Assert
    expect(open.map(({ id, ask, sites: asked }) => [id, ask, asked])).toEqual([['call|a.ts|g|0|g', 'Can any input call `g`?', ['g1', 'g2']]])
  })

  it('asks only of the outermost uncalled function, the functions it makes asking nothing of their own', { meta: { steps: 338 } }, () => {
    const sites = [siteOf('s1', 'caught'), { ...siteOf('g1', 'unreached', 'a'), owner: 'g', start: 20 }, { ...siteOf('h1', 'unreached', 'b'), owner: 'g.h', start: 30 }]
    const functions = { named: new Set(['["a.ts","g"]']), enteredBy: new Map<string, Set<string>>(), taken: new Set<string>() }
    expect(siteQuestionsOf(sites, new Set(), new Set(), functions).open.map(({ id, sites: asked }) => [id, asked])).toEqual([['call|a.ts|g|0|g', ['g1', 'h1']]])
  })

  it('asks nothing of a site inside a longer span no test reached, which the longer span asks of', { meta: { steps: 299 } }, () => {
    const outer = { ...siteOf('o', 'unreached', 'if (a) { b() }'), start: 10 }
    const inner = { ...siteOf('i', 'unreached', 'b()'), start: 19 }
    expect(siteQuestionsOf([siteOf('s1', 'caught'), outer, inner]).open.map(({ id }) => id)).toEqual(['reach|a.ts|f|0|if (a) { b() }'])
  })

  it('keeps a question inside a span reached by another variant on that span', { meta: { steps: 280 } }, () => {
    const outer = { ...siteOf('o', 'unreached', 'if (a) { b() }'), start: 10 }
    const reached = { ...outer, key: 'r', status: 'caught' as const }
    const inner = { ...siteOf('i', 'survived', 'b()'), start: 19 }

    const { open } = siteQuestionsOf([outer, reached, inner])

    expect(open.filter(({ kind }) => kind === 'tell').map(({ sites }) => sites)).toEqual([['i']])
  })

  it('asks once of two sites that ask the very same thing, as two mutators making one edit do', { meta: { steps: 184 } }, () => {
    const { open } = siteQuestionsOf([siteOf('s1', 'survived'), siteOf('s2', 'survived')])
    expect(open.map(({ id, sites: asked }) => [id, asked])).toEqual([['tell|a.ts|f|0|x > 1', ['s1', 's2']]])
  })

  it('numbers a whole function body and a reference to that function separately', { meta: { steps: 640 } }, () => {
    const choicesFor = (comment: string): string[] | undefined => {
      const owner = 'createCache'
      const body = `{\n  // ${comment}\n  return { size: 1 }\n}`
      const sites = [
        { ...siteOf('body', 'caught', body), owner, mutator: 'BlockStatement', replacement: '{}' },
        { ...siteOf('expression', 'caught'), owner, start: 50 },
        { ...siteOf('recursive', 'caught', owner), owner, start: 60 },
      ]
      const caughtBy = new Map(sites.map(({ key }) => [key, new Set(['test'])]))
      const { all } = siteQuestionsOf(sites)
      return answerChoicesOf(new Set(['test']), all, evidenceOf(caughtBy))
        .get('test')
        ?.slice(1)
    }

    const before = choicesFor('Describe the cache')
    const after = choicesFor('Clarify how the cache works')

    expect(before).toEqual(['`answers: "tell|a.ts|createCache|0|createCache"`', '`answers: "tell|a.ts|createCache|0|x > 1"`', '`answers: "tell|a.ts|createCache|1|createCache"`'])
    expect(after).toEqual(before)
  })

  it("asks a behavior question of a surviving outcome, numbered apart from tell questions so adding outcomes moves no other question's id", { meta: { steps: 192 } }, () => {
    const outcome = { ...siteOf('o', 'survived'), mutator: 'Outcome', replacement: 'undefined' }
    const { open } = siteQuestionsOf([outcome, { ...siteOf('t', 'survived'), start: 0 }])
    expect(open.map(({ id }) => id).toSorted()).toEqual(['behavior|a.ts|f|0|x > 1', 'tell|a.ts|f|0|x > 1'])
  })

  it('asks once whether an expression should matter when it survives forced both true and false', { meta: { steps: 211 } }, () => {
    // Arrange
    const forced = (key: string, replacement: string): JudgedSite => ({ ...siteOf(key, 'survived'), mutator: 'ConditionalExpression', replacement: `(${replacement})` })

    // Act
    const { open } = siteQuestionsOf([forced('t', 'true'), forced('f', 'false')])

    // Assert
    const matter = ['matter|a.ts|f|0|x > 1', 'Should `x > 1` matter in `f`?', ['yes: add an input where its value changes the result', 'no: remove it'], ['t', 'f']]
    expect(open.map(({ id, ask, answers, sites: asked }) => [id, ask, answers, asked])).toEqual([matter])
  })
})

describe('testedPatternsOf', () => {
  type Call = Parameters<typeof testedPatternsOf>[0]['calls'][number]

  // The patterns of `lib.ts` its calls have tested, the graph read from its source, each call of `word` as given and every other one a plain call that returned.
  const testedIn = (body: string, call: Partial<Call> = {}): string[] => {
    const source = `export const wordPattern = /a/\n${body}`
    const parsed = parsedOf(source, 'lib.ts')
    const symbols = symbolGraphOf({ files: [fileSymbolsOf('lib.ts', source, fileTreeOf('lib.ts', scanOf(parsed)))], roots: new Map([['lib.ts', 'entry']]), resolve: () => null })
    const { nodes, edges } = reachOf(symbols, { unused: [], patternTests: new Map() })
    const asked = nodes.map((node) => Object.assign(node, { ask: node.kind === 'export' && node.name === 'wordPattern' ? ('test' as const) : ('none' as const) }))
    const calls = [{ exportKey: unitKeyOf('lib.ts', 'word'), testKey: 't', outcome: 'returned' as const, isPathCut: false, ...call }]
    const tested = testedPatternsOf({ nodes: asked, edges, certain: certainReadsOf('lib.ts', dataOf(pathsOf(parsed))), calls, passing: new Set(['t']) })
    return asked.filter(({ key }) => tested.has(key)).map(({ name }) => name)
  }
  const reading = 'export const word = (text: string) => wordPattern.test(text)'

  it('takes a pattern as tested once a call of an exported function that reads it returned', { meta: { steps: 16843, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
    const forms = [reading, 'export function word() { return wordPattern }', 'function find() { return wordPattern }\nexport { find as word }', 'export const word = () => 1\nexport const other = () => wordPattern']
    expect(forms.map((form) => testedIn(form))).toEqual([['wordPattern'], ['wordPattern'], ['wordPattern'], []])
  })

  it('takes none as tested by a call that threw, has not settled, has its path cut, as a generator, or came from no passing test', { meta: { steps: 18599, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
    const calls: Partial<Call>[] = [{ outcome: 'threw' }, { outcome: 'promised' }, { isPathCut: true }, { testKey: 'failing' }]
    expect(calls.map((call) => testedIn(reading, call))).toEqual([[], [], [], []])
  })

  it('takes none as tested that a call can return without reading, or that only a value or another function reads', { meta: { steps: 29119, stepsReason: 'it plans a file from source, which the lighter tests skip' } }, () => {
    const bodies = ['if (text) return 1; return wordPattern', 'try { return text().match(wordPattern) } catch { return 1 }', 'return class { pattern = wordPattern }', 'return find']
    const forms = bodies.map((body) => `const find = () => wordPattern\nexport function word(text) { ${body} }`)
    expect([...forms, 'const source = wordPattern.source\nexport const word = () => source'].map((form) => testedIn(form))).toEqual([[], [], [], [], []])
  })
})

describe('unusedQuestionsOf', () => {
  const nodeOf = (key: string, kind: 'file' | 'export' | 'function', name: string, ask: 'none' | 'remove' | 'unexport' | 'test' | 'tests', alongside = ''): ReachNode => ({
    key,
    file: 'src/a.ts',
    kind,
    name,
    line: 3,
    parsed: true,
    ask,
    alongside,
    onlyTests: '',
    sharedTests: '',
    unnamedTests: '',
    patternTests: '',
  })

  it('names the imports a removal leaves unread', { meta: { steps: 91 } }, () => {
    expect(unusedQuestionsOf([nodeOf('e', 'export', 'getHits', 'remove', 'hitOutput, verdictOutput')]).open[0]?.ask).toBe(
      'Nothing reaches `getHits` in `src/a.ts` from the entries or tests. Remove it and its import of `hitOutput`, `verdictOutput`?',
    )
  })

  it('asks plainly whether to remove an export nothing reaches', { meta: { steps: 83 } }, () => {
    const { open } = unusedQuestionsOf([nodeOf('e', 'export', 'x', 'remove')])
    expect(open.map(({ ask, answers }) => [ask, answers])).toEqual([['Nothing reaches `x` in `src/a.ts` from the entries or tests. Remove it?', ['yes: remove it', 'no: add it to the entries or a test']]])
  })

  it('names a file nothing reaches by its path alone', { meta: { steps: 75 } }, () => {
    expect(unusedQuestionsOf([nodeOf('f', 'file', 'src/a.ts', 'remove')]).open[0]?.ask).toBe('Nothing reaches `src/a.ts` from the entries or tests. Remove it?')
  })

  it('asks to unexport an export only its own file reads', { meta: { steps: 83 } }, () => {
    expect(unusedQuestionsOf([nodeOf('e', 'export', 'x', 'unexport')]).open.map(({ kind, ask }) => [kind, ask])).toEqual([['unexport', 'Only `src/a.ts` itself reads `x`. Unexport it?']])
  })

  it('asks whether code only tests reach goes with the tests reaching only it, naming those that only drop it', { meta: { steps: 91 } }, () => {
    const node = { ...nodeOf('e', 'export', 'x', 'tests'), onlyTests: 'a.test.ts::x > dead', sharedTests: 'a.test.ts::x > both' }
    expect(unusedQuestionsOf([node]).open.map(({ kind, ask, answers }) => [kind, ask, answers])).toEqual([
      [
        'testonly',
        'Only tests reach `x` in `src/a.ts`. Remove it and the tests, hooks and groups that reach only it (`a.test.ts::x > dead`), dropping it from `a.test.ts::x > both`, or add it to the entries?',
        ['yes: remove it and the tests, hooks and groups that reach only it', 'no: add it to the entries'],
      ],
    ])
  })

  it('names the files holding tests crush could not name that reach test-only code', { meta: { steps: 87 } }, () => {
    const node = { ...nodeOf('e', 'export', 'x', 'tests'), unnamedTests: 'a.test.ts' }
    expect(unusedQuestionsOf([node]).open[0]?.ask).toBe('Only tests reach `x` in `src/a.ts`. Remove it and its import in the tests, or add it to the entries? Tests crush could not name call it: `a.test.ts`.')
  })

  it('asks for a test of a pattern no test reads', { meta: { steps: 83 } }, () => {
    expect(unusedQuestionsOf([nodeOf('e', 'export', 'xPattern', 'test')]).open.map(({ kind, ask }) => [kind, ask])).toEqual([['untested', 'No test reads the pattern `xPattern` in `src/a.ts`. Test it?']])
  })

  it('asks nothing of a pattern a test runs already, and keeps its question among those it could ask', { meta: { steps: 82 } }, () => {
    const { all, open } = unusedQuestionsOf([nodeOf('e', 'export', 'xPattern', 'test')], new Set(['e']))
    expect([all.some(({ kind }) => kind === 'untested'), open]).toEqual([true, []])
  })

  it("keeps an open question's id when another closes", { meta: { steps: 329 } }, () => {
    const before = unusedQuestionsOf([nodeOf('a', 'export', 'a', 'remove'), nodeOf('b', 'export', 'b', 'remove')]).open.map(({ id }) => id)
    const after = unusedQuestionsOf([nodeOf('a', 'export', 'a', 'none'), nodeOf('b', 'export', 'b', 'remove')]).open.map(({ id }) => id)
    expect(after).toEqual([before[1]])
  })

  it("asks nothing of a module's namespace or a function, which its binding or owner stands for", { meta: { steps: 6 } }, () => {
    expect(unusedQuestionsOf([nodeOf('n', 'export', '*', 'remove'), nodeOf('i', 'function', '', 'remove')]).all).toEqual([])
  })
})

describe('answerProblemsOf', () => {
  let all: ReturnType<typeof siteQuestionsOf>['all'] = []
  beforeAll(() => {
    all = siteQuestionsOf([siteOf('s1', 'caught')]).all
  })
  const tell = 'tell|a.ts|f|0|x > 1'
  const reach = 'reach|a.ts|f|0|x > 1'

  it('accepts a test answering a side question that takes that side, whether or not it catches anything', { meta: { steps: 221 } }, () => {
    const untaken: JudgedSite = { key: 'c', kind: 'crush', mutator: '', file: 'a.ts', owner: 'f', code: 'x > 1', replacement: '', side: 'false', start: 0, line: 2, status: 'unreached', point: '', crush: '' }
    const { all: asked } = siteQuestionsOf([siteOf('s1', 'caught'), untaken])
    expect(answerProblemsOf([{ test: 't', id: 'side|a.ts|f|0|x > 1' }], asked, evidenceOf(new Map(), new Map([['c', new Set(['t'])]])))).toEqual([])
  })

  it('refuses a test answering a call question that reached code in the function but never counted as entering it, as one that failed', { meta: { steps: 132 } }, () => {
    const { all: asked } = siteQuestionsOf([{ ...siteOf('g1', 'unreached'), owner: 'g' }])
    const id = 'call|a.ts|g|0|g'
    expect(answerProblemsOf([{ test: 't', id }], asked, evidenceOf(new Map(), new Map([['g1', new Set(['t'])]])))).toEqual([{ test: 't', id, problem: 'does not reach the code it answers for' }])
  })

  it('accepts a test answering a call question its entry closed, since the question stays among those crush asks', { meta: { steps: 106 } }, () => {
    const functions = { named: new Set(['["a.ts","g"]']), enteredBy: new Map([['["a.ts","g"]', new Set(['t'])]]), taken: new Set<string>() }
    const { all: asked, enteredFor } = siteQuestionsOf([{ ...siteOf('g1', 'caught'), owner: 'g' }], new Set(), new Set(), functions)
    expect(answerProblemsOf([{ test: 't', id: 'call|a.ts|g|0|g' }], asked, { ...evidenceOf(), enteredFor })).toEqual([])
  })

  it('accepts a test answering a matter question its catch closed, since the question stays among those crush asks', { meta: { steps: 210 } }, () => {
    const forced = (key: string, replacement: string, status: JudgedSite['status']): JudgedSite => ({ ...siteOf(key, status), mutator: 'ConditionalExpression', replacement: `(${replacement})` })
    const { all: asked } = siteQuestionsOf([forced('t1', 'true', 'caught'), forced('f1', 'false', 'survived')])
    expect(answerProblemsOf([{ test: 't', id: 'matter|a.ts|f|0|x > 1' }], asked, evidenceOf(new Map([['t1', new Set(['t'])]])))).toEqual([])
  })

  it('accepts a test that caught the change it answers for', { meta: { steps: 6 } }, () => {
    expect(answerProblemsOf([{ test: 't', id: tell }], all, evidenceOf(new Map([['s1', new Set(['t'])]])))).toEqual([])
  })

  it('refuses a test that did not catch the change it answers for', { meta: { steps: 7 } }, () => {
    expect(answerProblemsOf([{ test: 't', id: tell }], all, evidenceOf())).toEqual([{ test: 't', id: tell, problem: 'does not catch the change it answers for' }])
  })

  it('accepts a test that reaches the node a graph question names, and refuses one that does not', { meta: { steps: 96 } }, () => {
    const { all: asked } = unusedQuestionsOf([{ key: 'n', file: 'src/a.ts', kind: 'export', name: 'x', line: 1, parsed: true, ask: 'remove', alongside: '', onlyTests: '', sharedTests: '', unnamedTests: '', patternTests: '' }])
    const id = 'unused|src/a.ts||0|x'
    const evidence = evidenceOf(new Map(), new Map([['n', new Set(['t'])]]))
    expect([answerProblemsOf([{ test: 't', id }], asked, evidence), answerProblemsOf([{ test: 'u', id }], asked, evidence)]).toEqual([[], [{ test: 'u', id, problem: 'does not reach the code it answers for' }]])
  })

  it('refuses a test that did not reach the code it answers a reach question for', { meta: { steps: 7 } }, () => {
    expect(answerProblemsOf([{ test: 't', id: reach }], all, evidenceOf(new Map([['s1', new Set(['t'])]])))).toEqual([{ test: 't', id: reach, problem: 'does not reach the code it answers for' }])
  })

  it('accepts a test reaching any one site of a reach question', { meta: { steps: 191 } }, () => {
    const { all: asked } = siteQuestionsOf([siteOf('s1', 'unreached'), siteOf('s2', 'unreached')])
    expect(answerProblemsOf([{ test: 't', id: reach }], asked, evidenceOf(new Map(), new Map([['s2', new Set(['t'])]])))).toEqual([])
  })

  it('accepts a test whose own call threw from the site a finding asks at', { meta: { steps: 46 } }, () => {
    const asked = findingQuestionsOf([{ plugin: 'p', key: 'a.ts:7', file: 'a.ts', line: 7, function: 'f', input: '[1]' }])
    const caughtBy = findingCaughtOf({ calls: [{ exportKey: 'a.ts#f', testKey: 't', thrownAt: 'a.ts:7' }], properties: new Set() })
    expect(answerProblemsOf([{ test: 't', id: itemAt(asked, 0).id }], asked, evidenceOf(caughtBy, new Map()))).toEqual([])
  })

  it('accepts a test that calls the property a finding names', { meta: { steps: 46 } }, () => {
    const asked = findingQuestionsOf([{ plugin: 'p', key: 'a.test.ts#p', file: 'a.test.ts', line: 3, function: 'p', input: '{}' }])
    const caughtBy = findingCaughtOf({ calls: [{ exportKey: 'a.test.ts#p', testKey: 't', thrownAt: null }], properties: new Set(['a.test.ts#p']) })
    expect(answerProblemsOf([{ test: 't', id: itemAt(asked, 0).id }], asked, evidenceOf(caughtBy, new Map()))).toEqual([])
  })

  it('refuses an id crush never asks', { meta: { steps: 1 } }, () => {
    expect(answerProblemsOf([{ test: 't', id: 'tell|b.ts|g|0|y' }], all, evidenceOf())).toEqual([{ test: 't', id: 'tell|b.ts|g|0|y', problem: 'names no question crush asks, so remove this meta.answers declaration' }])
  })
})

describe('answerChoicesOf', () => {
  it('offers closed call and reach questions a test can answer without catching their sites', { meta: { steps: 133 } }, () => {
    const unit = unitKeyOf('a.ts', 'f')
    const functions = { named: new Set([unit]), enteredBy: new Map([[unit, new Set(['t'])]]), taken: new Set<string>() }
    const { all, enteredFor } = siteQuestionsOf([siteOf('s1', 'caught')], new Set(), new Set(), functions)
    const evidence = { ...evidenceOf(new Map(), new Map([['s1', new Set(['t'])]])), enteredFor }
    const tests = new Set(['t'])
    const choices = answerChoicesOf(tests, all, evidence)
    expect(choices.get('t')?.slice(1)).toEqual(['`answers: "reach|a.ts|f|0|x > 1"`', '`answers: "call|a.ts|f|0|f"`'])
  })
})

describe('testQuestionsOf', () => {
  it('keeps the printed title and id of a duplicate registration even when only it is removable', { meta: { steps: 84 } }, () => {
    const names = new Map([
      ['first', { file: 'test.ts', groups: [], title: 'case' }],
      ['duplicate', { file: 'test.ts', groups: [], title: 'case', occurrence: 1 }],
      ['literal', { file: 'test.ts', groups: [], title: 'case #2' }],
    ])
    const duplicate = { key: 'duplicate', firsts: 0, backups: [] }
    const literal = { key: 'literal', firsts: 0, backups: [] }
    const [question] = testQuestionsOf([duplicate], names)
    expect([question?.id, question?.ask]).toEqual(['test|test.ts||0|case #2', '`case #2` catches no change first and is nowhere the only test. Remove it?'])
    expect(testQuestionsOf([duplicate, literal], names).map(({ id }) => id)).toEqual(['test|test.ts||0|case #2', 'test|test.ts||1|case #2'])
  })
  it('asks to remove a test that catches changes other kept tests also catch, naming each by count', { meta: { steps: 28 } }, () => {
    const names = new Map([
      ['two', { file: 'src/a.test.ts', groups: ['sums'], title: 'adds two' }],
      ['one', { file: 'src/a.test.ts', groups: ['sums'], title: 'adds one' }],
    ])
    const [question] = testQuestionsOf([{ key: 'two', firsts: 3, backups: [{ key: 'one', count: 3 }] }], names)
    expect([question?.id, question?.ask]).toEqual([
      'test|src/a.test.ts|sums|0|adds two',
      'Every change `adds two` catches, a kept test also catches, and it is nowhere the only test. Remove it?\n   catches 3 changes first, also caught by `adds one` (3)',
    ])
  })

  it('asks to remove a test that catches no change first', { meta: { steps: 18 } }, () => {
    const names = new Map([['two', { file: 'src/a.test.ts', groups: [], title: 'adds two' }]])
    const [question] = testQuestionsOf([{ key: 'two', firsts: 0, backups: [] }], names)
    expect([question?.id, question?.ask]).toEqual(['test|src/a.test.ts||0|adds two', '`adds two` catches no change first and is nowhere the only test. Remove it?'])
  })
})

describe('findingQuestionsOf', () => {
  it('asks of a finding by its throw site, naming the plugin, the input and the function it failed in', { meta: { steps: 35 } }, () => {
    const [question] = findingQuestionsOf([{ plugin: 'crush-fuzz', key: 'src/a.ts:4:11', file: 'src/a.ts', line: 4, function: 'check', input: '[{"n":100}]' }])
    expect([question?.id, question?.line, question?.ask]).toEqual([
      'finding|src/a.ts||0|src/a.ts:4:11',
      4,
      'crush-fuzz called `check` with `[{"n":100}]` and it failed `src/a.ts:4:11`, which no test covers. Is that input one a caller can send?',
    ])
  })

  it('keeps a shared site question id whichever target is listed first', { meta: { steps: 74 } }, () => {
    const f = { plugin: 'p', key: 'a.ts:7', file: 'a.ts', line: 7, function: 'f', input: '[1]' }
    const g = { ...f, function: 'g' }
    expect(findingQuestionsOf([g, f]).map(({ id }) => id)).toEqual(findingQuestionsOf([f, g]).map(({ id }) => id))
  })

  it('asks once of a site two targets found, at the first finding, naming its plugin', { meta: { steps: 37 } }, () => {
    const first = { plugin: 'first-plugin', key: 'a.ts:7', file: 'a.ts', line: 7, function: 'first', input: '[1]' }
    const asked = findingQuestionsOf([first, { ...first, plugin: 'second-plugin', function: 'second', input: '[2]' }])
    expect([asked.length, asked[0]?.ask.startsWith('first-plugin called `first` with `[1]`')]).toEqual([1, true])
  })

  it('shows at most a capped length of a long input, keeping the id the same', { meta: { steps: 35 } }, () => {
    const [question] = findingQuestionsOf([{ plugin: 'p', key: 's', file: 'a.ts', line: 1, function: 'f', input: 'x'.repeat(2000) }])
    expect([question?.id, question?.ask.includes('x'.repeat(1025))]).toEqual(['finding|a.ts||0|s', false])
  })
})

describe('answers', () => {
  it('answers a side question by adding the input or removing what that side runs', { meta: { steps: 15 } }, () => {
    const [question] = questionsOf([{ kind: 'side', file: 'a.ts', function: 'f', code: 'x > 1', replacement: 'false' }])
    expect(question?.answers).toEqual(['yes: add that input', 'no: remove what runs when it is false'])
  })

  it("answers a loop's second-pass question by adding the input or letting it run once", { meta: { steps: 15 } }, () => {
    const [question] = questionsOf([{ kind: 'side', file: 'a.ts', function: 'f', code: 'while (a) b()', replacement: 'repeat' }])
    expect(question?.answers).toEqual(['yes: add that input', 'no: let it run once'])
  })

  it('answers a test question by removing the test or keeping it with a reason', { meta: { steps: 8 } }, () => {
    const [question] = questionsOf([{ kind: 'test', file: 'a.test.ts', function: 'g', code: 't', replacement: '' }])
    expect(question?.answers).toEqual(['yes: remove it', 'no: keep it with `{ meta: { keeps: <reason> } }`'])
  })

  it('names a test by its describe groups as its function, so two groups with one title ask apart', { meta: { steps: 36 } }, () => {
    const names = new Map([
      ['nested', { file: 'a.test.ts', groups: ['g', 'h'], title: 't' }],
      ['outer', { file: 'a.test.ts', groups: ['g'], title: 't' }],
    ])
    expect(
      testQuestionsOf(
        [
          { key: 'nested', firsts: 0, backups: [] },
          { key: 'outer', firsts: 0, backups: [] },
        ],
        names,
      ).map(({ id }) => id),
    ).toEqual(['test|a.test.ts|g > h|0|t', 'test|a.test.ts|g|0|t'])
  })

  it('lists every test also catching what a removable test catches, separated', { meta: { steps: 44 } }, () => {
    const names = new Map(['t', 'u', 'v'].map((title) => [title, { file: 'a.test.ts', groups: [], title }]))
    const removable = [
      {
        key: 't',
        firsts: 2,
        backups: [
          { key: 'u', count: 1 },
          { key: 'v', count: 1 },
        ],
      },
    ]
    const [question] = testQuestionsOf(removable, names)
    expect(question?.ask.split('\n')[1]).toBe('   catches 2 changes first, also caught by `u` (1), `v` (1)')
  })

  it('asks a tell question of a site and a reach question of its span, but no side question of a mutant', { meta: { steps: 128 } }, () => {
    const { all } = siteQuestionsOf([{ key: 's', kind: 'tell', mutator: 'EqualityOperator', file: 'a.ts', owner: 'f', code: 'x > 1', replacement: 'x >= 1', side: '', start: 0, line: 1, status: 'survived', point: '', crush: '' }])
    expect(all.map(({ id }) => id)).toEqual(['tell|a.ts|f|0|x > 1', 'reach|a.ts|f|0|x > 1', 'call|a.ts|f|0|f'])
  })

  it('asks one reach question of sites sharing a span, and one each of spans differing only in file, place or code', { meta: { steps: 688 } }, () => {
    const at = (key: string, file: string, start: number, code: string): JudgedSite => ({ ...tellOf, key, file, code, replacement: 'y', start, line: 1, status: 'unreached' })
    const { open } = siteQuestionsOf([ran, { ...ran, key: 'ran b', file: 'b.ts' }, at('1', 'a.ts', 0, 'x'), at('2', 'a.ts', 0, 'x'), at('3', 'b.ts', 0, 'x'), at('4', 'a.ts', 5, 'x'), at('5', 'a.ts', 0, 'z')])
    expect(open.filter(({ kind }) => kind === 'reach').map(({ sites }) => sites)).toEqual([['1', '2'], ['3'], ['4'], ['5']])
  })
})

describe('spans', () => {
  const at = (key: string, owner: string, code: string, status: JudgedSite['status'], kind: JudgedSite['kind'] = 'tell', side = ''): JudgedSite => ({
    key,
    kind,
    mutator: kind === 'tell' ? 'EqualityOperator' : '',
    file: 'a.ts',
    owner,
    code,
    replacement: kind === 'tell' ? 'z' : '',
    side,
    start: 0,
    line: 1,
    status,
    point: '',
    crush: '',
  })

  it('keeps apart two spans whose function and code would run together', { meta: { steps: 396 } }, () => {
    const { open } = siteQuestionsOf([ran, { ...ran, key: 'ran fx', owner: 'fx' }, at('1', 'fx', 'y', 'unreached'), at('2', 'f', 'xy', 'unreached')])
    expect(open.filter(({ kind }) => kind === 'reach').length).toBe(2)
  })

  it('asks whether any input runs a span when any one of its sites is unreached', { meta: { steps: 184 } }, () => {
    const { open } = siteQuestionsOf([at('1', 'f', 'x', 'unreached'), at('2', 'f', 'x', 'caught')])
    expect(open.filter(({ kind }) => kind === 'reach').map(({ sites }) => sites)).toEqual([['1', '2']])
  })

  it('does not ask for a second pass of a loop whose body has only run once', { meta: { steps: 203 } }, () => {
    const { open } = siteQuestionsOf([at('1', 'f', 'while (a) b()', 'unreached', 'crush', 'repeat'), at('2', 'f', 'while (a) b()', 'caught', 'crush', 'true')])
    expect(open).toEqual([])
  })

  it('asks one reach question of each place the same code is written in one function, on its own line', { meta: { steps: 381 } }, () => {
    const first: JudgedSite = { ...at('1', 'f', '() => idle', 'unreached', 'crush', 'true'), start: 10, line: 3 }
    const second: JudgedSite = { ...at('2', 'f', '() => idle', 'unreached', 'crush', 'true'), start: 40, line: 7 }
    const { open } = siteQuestionsOf([ran, first, second])
    expect(open.filter(({ kind }) => kind === 'reach').map(({ id, sites, line }) => [id, sites, line])).toEqual([
      ['reach|a.ts|f|0|() => idle', ['1'], 3],
      ['reach|a.ts|f|1|() => idle', ['2'], 7],
    ])
  })
})

describe('stepsQuestionsOf', () => {
  const counted = (fields: [string, string[], string], steps: number, statedSteps: number | null, stepsReason: string | null = null, outside: string[] = []): Counted => {
    const [file, groups, title] = fields
    return { key: JSON.stringify(fields), file, groups, title, steps, statedSteps, stepsReason, outside, isSteady: true }
  }

  it('keeps a title containing both separators whole when another question closes', { meta: { steps: 91 } }, () => {
    const first = counted(['a::b.test.ts', ['g > h'], 'value::first'], 3, null)
    const second = counted(['a::b.test.ts', ['g'], 'value::second > final'], 3, null)
    const before = stepsQuestionsOf([first, second]).map(({ id }) => id)
    const after = stepsQuestionsOf([{ ...first, statedSteps: 3 }, second]).map(({ id }) => id)
    expect({ before, after }).toEqual({
      before: ['steps|a::b.test.ts|g > h|0|value::first%7Ccount', 'steps|a::b.test.ts|g|0|value::second > final%7Ccount'],
      after: ['steps|a::b.test.ts|g|0|value::second > final%7Ccount'],
    })
  })

  it('asks a test that states no count whether its steps are the work it needs, naming the count to write', { meta: { steps: 23 } }, () => {
    const [question] = stepsQuestionsOf([counted(['a.test.ts', ['g'], 't'], 3, null)])
    expect([question?.id, question?.ask, question?.answers]).toEqual([
      'steps|a.test.ts|g|0|t%7Ccount',
      '`t` took 3 steps and its test states no count. Is that the work it needs?',
      ["yes: write `steps: 3` in the test's meta, then record again", 'no: make the code `t` runs do less work'],
    ])
  })

  it('asks a test that took more steps than it states whether it should', { meta: { steps: 24 } }, () => {
    expect(stepsQuestionsOf([counted(['a.test.ts', [], 't'], 5, 3)]).map(({ id, ask, answers }) => [id, ask, answers])).toEqual([
      ['steps|a.test.ts||0|t%7Ccount', '`t` took 5 steps, its test states 3. Should it take more?', ["yes: write `steps: 5` in the test's meta, then record again", 'no: make the code do less work, back to its stated steps']],
    ])
  })

  it('asks a test that took fewer steps than it states whether it should', { meta: { steps: 28 } }, () => {
    expect(stepsQuestionsOf([counted(['a.test.ts', [], 't'], 2, 3)]).map(({ id, ask, answers }) => [id, ask, answers])).toEqual([
      [
        'steps|a.test.ts||0|t%7Ccount',
        '`t` took 2 steps, its test states 3. Should it take fewer?',
        ["yes: write `steps: 2` in the test's meta, then record again", 'no: find where the work went, as into a file crush leaves uninstrumented'],
      ],
    ])
  })

  it('asks a test that took fewer steps while its file loads an uninstrumented project file whether the work moved there', { meta: { steps: 35 } }, () => {
    const asked = stepsQuestionsOf([counted(['a.test.ts', [], 't'], 2, 3, null, ['src/edges/io.ts', 'src/fixtures/a.ts'])])
    expect(asked.map(({ ask, answers }) => [ask, answers])).toEqual([
      [
        '`t` took 2 steps, its test states 3, and it reaches `src/edges/io.ts`, `src/fixtures/a.ts`, where no step counts. Did the work move there rather than shrink?',
        ['yes: move that work into a file crush instruments, then state the count in the test', "no: write `steps: 2` in the test's meta, then record again"],
      ],
    ])
  })

  it('asks a test whose two unforced runs did different work to make its work steady, whatever count it states', { meta: { steps: 66 } }, () => {
    const unsteady = (statedSteps: number | null): Counted => ({ ...counted(['a.test.ts', [], 't'], 5, statedSteps), isSteady: false })
    expect([null, 5, 3].map((stated) => stepsQuestionsOf([unsteady(stated)]).map(({ id, ask, answers }) => [id, ask, answers]))).toEqual(
      [null, 5, 3].map(() => [
        [
          'steps|a.test.ts||0|t%7Ccount',
          '`t` does different work on two runs with nothing forced, so its count of steps is unsteady. Can it do the same work on every run?',
          ['yes: make it do the same work on every run, as by resetting state it keeps between calls, then record again', 'no: leave its steps unstated, since no count holds across runs'],
        ],
      ]),
    )
  })

  it('asks nothing of a test that took the steps it states', { meta: { steps: 26 } }, () => {
    expect(stepsQuestionsOf([counted(['a.test.ts', [], 't'], 3, 3)])).toEqual([])
  })

  it('asks nothing of a test in a generated folder', { meta: { steps: 2 } }, () => {
    expect(stepsQuestionsOf([counted(['src/generated/a.test.ts', [], 't'], 3, null)])).toEqual([])
  })

  it('asks the tests over their count, then under it, then those stating none, then the heavy ones', { meta: { steps: 104 } }, () => {
    const tests = [counted(['a.test.ts', [], 'none'], 1, null), counted(['a.test.ts', [], 'under'], 1, 2), counted(['a.test.ts', [], 'heavy'], 2000, 2000), counted(['a.test.ts', [], 'over'], 2, 1)]
    expect(stepsQuestionsOf(tests).map(({ id }) => id)).toEqual(['steps|a.test.ts||0|over%7Ccount', 'steps|a.test.ts||0|under%7Ccount', 'steps|a.test.ts||0|none%7Ccount', 'steps|a.test.ts||0|heavy%7Cheavy'])
  })

  it('asks whether a test over the floor and over ten times its file median is larger than it needs', { meta: { steps: 83 } }, () => {
    const tests = [counted(['a.test.ts', [], 'small'], 100, 100), counted(['a.test.ts', [], 'mid'], 100, 100), counted(['a.test.ts', [], 'big'], 1001, 1001)]
    expect(stepsQuestionsOf(tests).map(({ ask }) => ask)).toEqual(["`big` takes 1,001 steps, more than 10 times its file's median of 100. Is its input or code larger than it needs?"])
  })

  it('asks nothing of a heavy test at or under the floor', { meta: { steps: 74 } }, () => {
    expect(stepsQuestionsOf([counted(['a.test.ts', [], 'a'], 1, 1), counted(['a.test.ts', [], 'b'], 1, 1), counted(['a.test.ts', [], 'c'], 1000, 1000)])).toEqual([])
  })

  it('asks nothing of a heavy test at ten times its file median', { meta: { steps: 75 } }, () => {
    expect(stepsQuestionsOf([counted(['a.test.ts', [], 'a'], 200, 200), counted(['a.test.ts', [], 'b'], 200, 200), counted(['a.test.ts', [], 'c'], 2000, 2000)])).toEqual([])
  })

  it('asks nothing of a heavy test whose reason sits beside the count it took', { meta: { steps: 77 } }, () => {
    expect(stepsQuestionsOf([counted(['a.test.ts', [], 'a'], 1, 1), counted(['a.test.ts', [], 'b'], 1, 1), counted(['a.test.ts', [], 'c'], 1001, 1001, 'walks a whole program')])).toEqual([])
  })

  it("keeps a heavy test's question id when its count question closes", { meta: { steps: 168 } }, () => {
    const tests = (stated: number): Counted[] => [counted(['a.test.ts', [], 'a'], 1, 1), counted(['a.test.ts', [], 'b'], 1, 1), counted(['a.test.ts', [], 'c'], 1001, stated)]
    expect([stepsQuestionsOf(tests(1002)).map(({ id }) => id), stepsQuestionsOf(tests(1001)).map(({ id }) => id)]).toEqual([['steps|a.test.ts||0|c%7Ccount', 'steps|a.test.ts||0|c%7Cheavy'], ['steps|a.test.ts||0|c%7Cheavy']])
  })

  it('weighs a test against the median of its own file only', { meta: { steps: 52 } }, () => {
    expect(stepsQuestionsOf([counted(['a.test.ts', [], 'a'], 1, 1), counted(['b.test.ts', [], 'b'], 1001, 1001)])).toEqual([])
  })
})

describe('generatedFolderPattern', () => {
  it('matches a path through a generated folder and no folder only named like one', { meta: { steps: 0 } }, () => {
    expect(['generated/a.test.ts', 'src/generated/a.test.ts', 'src/ungenerated/a.test.ts', 'src/generated.test.ts'].map((path) => generatedFolderPattern.test(path))).toEqual([true, true, false, false])
  })
})
