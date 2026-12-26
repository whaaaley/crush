// oxlint-disable typescript/no-unsafe-call, typescript/no-unsafe-member-access -- this file handles values the code under test makes, passes or throws, which no static type names
import { compileFunction } from 'node:vm'
import { assert, beforeAll, describe, expect, it } from 'vite-plus/test'
import { itemAt } from '../utils/lookup.ts'
import { parsedOf } from '../utils/ast.testing.ts'
import { callLimit, countersOf, stateOf, stepLimitFloor } from '../judge/counters.ts'
import { planFileOf, planTestOf, preludeOf, regexSpecialPattern } from './instrument.operations.ts'
import { mutationSettingsInput, planFileInput, type PlanTestInput } from './instrument.schema.ts'
import { dataOf } from '../utils/safe.testing.ts'

// The settings a project gives when it sets none.
const mutation = mutationSettingsInput.parse({})

// What every plan below shares: no fork plugins, the default settings, and numbering from zero.
const unplugged = { forkPlugins: { plugins: [], resolve: (): null => null }, mutation, pointBase: 0, siteBase: 0, unitBase: 0, counters: 'counters' }

type PlannedFile = NonNullable<ReturnType<typeof planFileOf>['data']>

// One source's plan, failing the test with the refusal when the plan refuses.
const plannedFileOf = (input: Parameters<typeof planFileOf>[0]): PlannedFile => {
  const { data, error } = planFileOf(input)
  assert(data, error?.message)
  return data
}

// Each crush of a source by its code and side, with whether forcing it skips work its test did.
const skipsOf = (source: string): string[] => {
  const parsed = parsedOf(source, 'a.ts')
  const { plan } = plannedFileOf({ path: 'a.ts', hash: 'h', source, parsed, project: new Map([['a.ts', parsed.program]]), ...unplugged })
  return plan.crushes.map(({ crush, code, side, skips }) => `${crush} ${code} ${side}: ${skips}`).toSorted()
}

describe('planFileOf', () => {
  it('credits only a second body entry, once per dynamic loop entry', { meta: { steps: 107604, stepsReason: 'The cases cover entry counts across loop forms, early exits, nested loops, and repeated invocations.' } }, () => {
    const inputs = [
      ['for (const k in { a: 1, b: 2 }) return k', false],
      ['for (const k of [1, 2]) return k', false],
      ['for (let i = 0; i < 1; i++) {}', false],
      ['for (let i = 0; i < 2; i++) {}', true],
      ['for (const k in { a: 1, b: 2 }) {}', true],
      ['for (const k of [1, 2]) {}', true],
      ['for (const k of [1, 2]) { for (const x of [k]) {} }', true],
      ['for (const k of [1]) {} for (const k of [2]) {}', false],
      ['for (let i = 0; i < 2; i++) { for (const x of [i]) {} }', true],
      ['const once = () => { for (const x of [1]) {} }; once(); once()', false],
      ['for (const k in { a: 1, b: 2 }) { try { continue } finally { return k } }', false],
      ['outer: for (const k of [1, 2]) { switch (k) { case 1: return k; continue outer; } return null }', false],
      ['let n = 1; while (n--) {}', false],
      ['for (let once = true; once && true; once = false) {}', false],
      ['const __p0 = 0; for (const k of [1, 2]) if (__p0 === 0) return k', false],
    ] as const
    const repeated = inputs.map(([loop]) => {
      const counters = stateOf()
      counters.current = 'baseline'
      const hooks = countersOf(counters)
      const code = planOf(`const f = () => { ${loop} }\nf()`).code.replace(preludeOf('counters'), '')
      compileFunction(code, Object.keys(hooks))(...Object.values(hooks))
      return counters.repeats.size > 0
    })
    expect(repeated).toEqual(inputs.map(([, repeats]) => repeats))
  })

  it('keeps captured exports with colliding delimited names under separate call limits', { meta: { steps: 5527 } }, () => {
    const counters = stateOf()
    counters.current = 'capture-identity'
    counters.isCapturing = true
    const hooks = countersOf(counters)
    const run = (path: string, source: string, exported: string, times: number): void => {
      const parsed = parsedOf(source, path)
      const { code } = plannedFileOf({ path, hash: 'h', source, parsed, project: new Map([[path, parsed.program]]), ...unplugged })
      const body = code.replace(preludeOf('counters'), '').replace(/export \{[^}]*\}/g, '')
      const invoke = compileFunction(`${body}\nfor (let i = 0; i < ${times}; i++) ${exported}()`, Object.keys(hooks))
      invoke(...Object.values(hooks))
    }

    run('a.ts', 'function f() { return 1 }\nexport { f as "b.ts#x" }', 'f', callLimit)
    run('a.ts#b.ts', 'const f = () => 2\nexport { f as x }', 'f', 1)
    expect(counters.calls.map(({ result }) => result)).toEqual([...Array.from({ length: callLimit }, () => 1), 2])
  })

  it('marks a crush whose forced test did work, which every test reaching it then misses', { meta: { steps: 5931 } }, () => {
    expect(skipsOf('const f = (q: number[]) => {\n  if (q.shift() === 0) return 1\n  return 2\n}\n')).toEqual(['force-fork q.shift() === 0 false: true', 'force-fork q.shift() === 0 true: true'])
  })

  it('leaves unmarked a crush whose test only reads', { meta: { steps: 5078 } }, () => {
    expect(skipsOf('const f = (a: number) => {\n  if (a > 0) return 1\n  return 2\n}\n')).toEqual(['force-fork a > 0 false: false', 'force-fork a > 0 true: false'])
  })

  describe(
    'instrumented.chainBody.step',
    {
      meta: {
        justifies: [
          {
            id: 'side|src/instrument/instrument.operations.ts|instrumented.chainBody.step|2|reference',
            basis: 'ee03a2c2fda8adaaed59dcc334251ef91e6f6ad05cbcaa36f5eb7fe7ac9cfa3c',
            reason: 'a method terminal is the callee member of its call, whose last link always leaves a reference, so the test only narrows the reference bind takes',
          },
        ],
      },
    },
    () => {
      it('leaves unmarked a short-circuit, whose left side still runs when forced', { meta: { steps: 3666 } }, () => {
        expect(skipsOf('const f = (g: () => number) => g() || 1\n')).toEqual(['force-fork 1 false: false', 'force-fork g() true: false'])
      })
    },
  )

  it('marks a crush of a braced callback that does work, which forcing it skips', { meta: { steps: 5680 } }, () => {
    expect(skipsOf('const f = (xs: number[]) => xs.some((x) => {\n  return g(x)\n})\n')).toEqual(['callback {\n  return g(x)\n} false: true', 'callback {\n  return g(x)\n} true: true'])
  })

  it('leaves unmarked a loop let through once, whose test still runs on its first pass', { meta: { steps: 4931 } }, () => {
    expect(skipsOf('const f = (q: number[]) => {\n  while (q.shift()) g()\n}\n')).toEqual(['force-fork q.shift() false: true', 'force-fork q.shift() true: true', 'loop-once q.shift() repeat: false'])
  })

  it('keys each crush by its kind, file, function, code and side', { meta: { steps: 7794 } }, () => {
    const source = 'const f = (a: number) => {\n  const g = () => {\n    if (a > 0) return 1\n    return 2\n  }\n  return g\n}\n'
    const parsed = parsedOf(source, 'a.ts')
    const { plan } = plannedFileOf({ path: 'a.ts', hash: 'h', source, parsed, project: new Map([['a.ts', parsed.program]]), ...unplugged })
    expect(plan.crushes.map(({ key }) => key)).toEqual(['["force-fork","a.ts","f.g","a > 0","false",0]', '["force-fork","a.ts","f.g","a > 0","true",0]'])
  })

  it('makes no switch whose replacement is the code it replaces, which no test could tell apart', { meta: { steps: 2535 } }, () => {
    const source = 'const f = (): boolean => {\n  return false\n}\n'
    const parsed = parsedOf(source, 'a.ts')
    const { plan } = plannedFileOf({ path: 'a.ts', hash: 'h', source, parsed, project: new Map([['a.ts', parsed.program]]), ...unplugged })
    expect(plan.switches.filter(({ mutator }) => mutator === 'EmptyReturn')).toEqual([])
  })

  const planOf = (source: string): PlannedFile => {
    const parsed = parsedOf(source, 'a.ts')
    return plannedFileOf({ path: 'a.ts', hash: 'h', source, parsed, project: new Map([['a.ts', parsed.program]]), ...unplugged })
  }

  it('keeps a pipe in the function name of a crush', { meta: { steps: 4684 } }, () => {
    const { crushes } = planOf("namespace['a|b'] = (a: boolean) => { if (a) return 1; return 2 }").plan
    expect(crushes.map(({ owner }) => owner)).toEqual(["namespace['a|b']", "namespace['a|b']"])
  })

  it('names a short-circuit crush by what it removes: the check on the left when it always runs the right, the right when it never does', { meta: { steps: 4682 } }, () => {
    const { crushes } = planOf('const f = (a: boolean, g: () => void) => {\n  a && g()\n}\n').plan
    expect(crushes.filter(({ crush }) => crush === 'force-fork').map(({ side, code }) => `${side}: ${code}`)).toEqual(['false: a', 'true: g()'])
  })

  it('wraps a while loop in a for counting its passes, so a loop let through once can be judged', { meta: { steps: 5427 } }, () => {
    expect(planOf('const f = (n: number) => {\n  while (n > 1) n--\n  return n\n}\n').code).toContain('for (let __p0 = 0; __l(0, __p0++) && (')
  })

  it("keeps a while loop's label on the for that wraps it", { meta: { steps: 5893 } }, () => {
    expect(planOf('const f = (n: number) => {\n  outer: while (n > 1) n--\n  return n\n}\n').code).toContain('outer: for (let __p0 = 0; __l(0, __p0++) && (')
  })

  it("counts a for loop's passes in a block declaring its counter, before any label", { meta: { steps: 7863 } }, () => {
    const { code } = planOf('const f = (n: number) => {\n  outer: for (let i = 0; i < n; i++) n--\n  return n\n}\n')
    expect([code.includes('{ let __p0 = 0; outer: for (let i = '), code.includes('; __l(0, __p0++) && (')]).toEqual([true, true])
  })

  it('leaves out a ConditionalExpression mutant forcing a fork test, which its crush already forces', { meta: { steps: 5078 } }, () => {
    const { switches } = planOf('const f = (a: number) => {\n  if (a > 1) return 1\n  return 2\n}\n').plan
    expect(switches.filter(({ mutator, code }) => mutator === 'ConditionalExpression' && code === 'a > 1')).toEqual([])
  })

  it('keeps a ConditionalExpression mutant on a comparison that is no fork test', { meta: { steps: 4909 } }, () => {
    const { switches } = planOf('const f = (a: number) => {\n  const big = a > 1\n  return big\n}\n').plan
    expect(
      switches
        .filter(({ mutator }) => mutator === 'ConditionalExpression')
        .map(({ replacement }) => replacement)
        .toSorted(),
    ).toEqual(['(false)', '(true)'])
  })

  it('numbers the same site written twice in one function by occurrence', { meta: { steps: 4404 } }, () => {
    const { switches } = planOf('const f = (a: number) => [a + 1, a + 1]\n').plan
    expect(switches.filter(({ mutator }) => mutator === 'ArithmeticOperator').map(({ key }) => key.slice(-3))).toEqual([',0]', ',1]'])
  })

  it('numbers apart sites whose function, code and replacement would run together', { meta: { steps: 9842 } }, () => {
    const { switches } = planOf('const f = (xa: number) => {\n  const big = xa > 1\n  return big\n}\nconst fx = (a: number) => {\n  const big = a > 1\n  return big\n}\n').plan
    expect(switches.filter(({ key }) => !key.endsWith(',0]'))).toEqual([])
  })

  it("counts a for loop's passes outside every label it has", { meta: { steps: 8898 } }, () => {
    expect(planOf('const f = (n: number) => {\n  a: b: c: for (let i = 0; i < n; i++) n--\n  return n\n}\n').code).toContain('{ let __p0 = 0; a: b: c: for (let i = ')
  })

  it('leaves out a mutant forcing the left side of a short-circuit, under && to true and under || to false', { meta: { steps: 8612 } }, () => {
    const forcedOf = (source: string): string[] => {
      return planOf(source)
        .plan.switches.filter(({ code }) => code === 'x > 1')
        .map(({ replacement }) => replacement)
    }
    expect([forcedOf('const f = (x: number, y: boolean) => x > 1 && y\n'), forcedOf('const f = (x: number, y: boolean) => x > 1 || y\n')]).toEqual([
      ['(x >= 1)', '(x <= 1)'],
      ['(x >= 1)', '(x <= 1)'],
    ])
  })

  it('makes no switch for a mutator left off until a project turns it on', { meta: { steps: 2485 } }, () => {
    expect(planOf('const f = function* () {\n  yield 1\n}\n').plan.switches.filter(({ mutator }) => mutator === 'YieldValue')).toEqual([])
  })

  it('numbers the points, switches and units of a file on from the bases it is given', { meta: { steps: 5078 } }, () => {
    const source = 'const f = (a: number) => {\n  if (a > 1) return 1\n  return 2\n}\n'
    const parsed = parsedOf(source, 'a.ts')
    const { plan } = plannedFileOf({ path: 'a.ts', hash: 'h', source, parsed, project: new Map([['a.ts', parsed.program]]), ...unplugged, pointBase: 5, siteBase: 9, unitBase: 3 })
    expect([plan.points.map(({ index }) => index), plan.switches[0]?.index, plan.units.map(({ index, name }) => `${index} ${name}`)]).toEqual([[5], 9, ['3 ', '4 f']])
  })

  // Each unit's hash by its name, '' for the top level.
  const hashesOf = (source: string): Map<string, string> => new Map(planOf(source).plan.units.map(({ name, hash }) => [name, hash]))
  // Planned before the tests rather than as the suite is collected, so the planner's sites count as reached by the tests, not by the module load.
  let original = new Map<string, string>()
  beforeAll(() => {
    original = hashesOf('const a = 1\nconst f = () => {\n  return a\n}\nconst g = (n: number) => n + 1\n')
  })

  it("changes only a function's own unit when a line inside it changes", { meta: { steps: 6019 } }, () => {
    const edited = hashesOf('const a = 1\nconst f = () => {\n  // probe\n  return a\n}\nconst g = (n: number) => n + 1\n')
    expect(['', 'f', 'g'].map((name) => edited.get(name) === original.get(name))).toEqual([true, false, true])
  })

  it('changes only the top level when code outside every function changes', { meta: { steps: 6013 } }, () => {
    const edited = hashesOf('const a = 2\nconst f = () => {\n  return a\n}\nconst g = (n: number) => n + 1\n')
    expect(['', 'f', 'g'].map((name) => edited.get(name) === original.get(name))).toEqual([false, true, true])
  })

  it('refuses a source or a test file whose tree the walk cannot read', { meta: { steps: 577 } }, () => {
    const parsed = parsedOf('a', 'a.ts')
    Reflect.set(itemAt(parsed.program.body, 0), 'type', 'Unknown')
    const file = { path: 'a.ts', hash: 'h', source: 'a', parsed }
    const source = planFileOf({ ...unplugged, ...file, project: new Map() })
    const test = planTestOf({ ...file, unitBase: 0, counters: 'c' })
    expect([source.error?.message, test.error?.message]).toEqual(['a.ts: no child keys of a node', 'a.ts: no child keys of a node'])
  })

  it('gives back the scopes of the test file it plans', { meta: { steps: 3247 } }, () => {
    const source = "import { it } from 'x'\nconst f = () => 1\nit('a', () => f())"
    const { paths } = dataOf(planTestOf({ path: 'a.test.ts', hash: 'h', source, parsed: parsedOf(source, 'a.test.ts'), unitBase: 0, counters: 'c' }))
    expect(paths.references.map(({ variable, isRead }) => `${variable} ${isRead ? 'r' : 'w'}`)).toEqual(['f w', 'it r', 'f r'])
  })

  it('marks every function of a test file entered, a nested one closing first, under counter names a test of the counters never imports', { meta: { steps: 4223 } }, () => {
    const source = '// head\nimport { it } from "x"\nit("a", () => { g() })\nconst f = (a) => (b) => b\n'
    const { code, plan } = dataOf(planTestOf({ path: 'a.test.ts', hash: 'h', source, parsed: parsedOf(source, 'a.test.ts'), unitBase: 0, counters: 'c' }))
    const marked =
      '// head\nimport { __e as __crushEntered, __m as __crushLoaded, __x as __crushCaptured, __b as __crushCapturedBody } from "c";__crushLoaded("a.test.ts");import { it } from "x"\nit("a", () => {__crushEntered(1); g() })\nconst f = (a) => (__crushEntered(2), (b) => (__crushEntered(3), b))\n'
    expect([code, plan.units.map(({ index, name }) => `${index} ${name}`)]).toEqual([marked, ['0 ', '1 <top>/0', '2 f', '3 f/0']])
  })

  it('wraps an exported function of a test file for capture under its own name, which keeps the calls to an export of its own file', { meta: { steps: 1497 } }, () => {
    const source = 'export const p = (x) => x\n'
    const { code } = dataOf(planTestOf({ path: 'a.test.ts', hash: 'h', source, parsed: parsedOf(source, 'a.test.ts'), unitBase: 0, counters: 'c' }))
    const wrapped =
      'import { __e as __crushEntered, __m as __crushLoaded, __x as __crushCaptured, __b as __crushCapturedBody } from "c";__crushLoaded("a.test.ts");export const p = __crushCaptured("[\\"a.test.ts\\",\\"p\\"]", { ["p"]: (x) => (__crushEntered(1), x) }["p"])\n'
    expect(code).toEqual(wrapped)
  })

  it('keeps the name of a test file export bound to __proto__, which a plain object key would turn into a prototype', { meta: { steps: 1280 } }, () => {
    // Arrange
    const source = 'export const __proto__ = () => 1\n'
    const { code } = dataOf(planTestOf({ path: 'a.test.ts', hash: 'h', source, parsed: parsedOf(source, 'a.test.ts'), unitBase: 0, counters: 'c' }))
    const [, held = ''] = /__crushCaptured\(".*?", (.*)\)\n$/.exec(code) ?? []
    const run = compileFunction(`return ${held}`, ['__crushEntered'])

    // Act
    const exported: unknown = run(() => undefined)

    // Assert
    expect(Object(exported).name).toBe('__proto__')
  })

  it('leaves an async function a test file declares unwrapped, so a throwing default parameter still rejects', { meta: { steps: 2148 } }, () => {
    const source = 'export async function q(a = f()) { return a }\n'
    const { code } = dataOf(planTestOf({ path: 'a.test.ts', hash: 'h', source, parsed: parsedOf(source, 'a.test.ts'), unitBase: 0, counters: 'c' }))
    expect(code.includes('__crushCapturedBody(')).toBe(false)
  })

  it('keeps unit hashes when a describe gains or rewrites a justification', { meta: { steps: 31859 } }, () => {
    const unitsFor = (options: string): PlanTestInput['units'] => {
      const source = `describe('f', ${options}() => { it('runs', () => f()) })`
      return dataOf(planTestOf({ path: 'a.test.ts', hash: 'h', source, parsed: parsedOf(source, 'a.test.ts'), unitBase: 0, counters: 'c' })).plan.units
    }

    const written = unitsFor("{ meta: { justifies: [{ id: 'first', basis: 'old', reason: 'Short.' }] } }, ")
    const rewritten = unitsFor("{ meta: { justifies: [{ id: 'second', basis: 'updated', reason: 'A different and longer reason.' }] } }, ")
    const placeholder = unitsFor('{ meta: { justifies: [] } }, ')
    expect([written, rewritten]).toEqual([placeholder, placeholder])
    expect(placeholder).not.toEqual(unitsFor(''))
    const withOtherMetadata = unitsFor("{ meta: { keeps: 'Keep this.', justifies: [{ id: 'first', basis: 'old', reason: 'Short.' }] } }, ")
    expect(withOtherMetadata).toEqual(unitsFor("{ meta: { keeps: 'Keep this.', justifies: [] } }, "))
  })

  it('keeps the text of the justifications but their bases in the unit hashes of a file whose own code names them or its metadata', { meta: { steps: 198072 } }, () => {
    const unitsFor = (reason: string, basis: string, code: string): PlanTestInput['units'] => {
      const source = `const f = describe('f', { meta: { justifies: [{ id: 'first', basis: '${basis}', reason: '${reason}' }] } }, () => {})\n${code}`
      return dataOf(planTestOf({ path: 'a.test.ts', hash: 'h', source, parsed: parsedOf(source, 'a.test.ts'), unitBase: 0, counters: 'c' })).plan.units
    }

    const codes = ['f.suite.meta.justifies', "f.suite.meta['justifies']", 'const { justifies } = f.suite.meta', 'Object.values(f.suite.meta)[0]', 'const { meta } = f.suite', 'import.meta.url', "it('g', { meta: { steps: 1 } }, () => {})"]
    const isKept = (code: string): boolean => unitsFor('One.', 'old', code)[0]?.hash !== unitsFor('Two.', 'old', code)[0]?.hash
    expect(codes.map(isKept)).toEqual([true, true, true, true, true, false, false])
    expect(codes.map((code) => unitsFor('One.', 'old', code))).toEqual(codes.map((code) => unitsFor('One.', 'new', code)))
  })

  it("keeps unit hashes when a test's steps, steps reason or answers change, which no verdict reads", { meta: { steps: 0 } }, () => {
    // Arrange
    const unitsFor = (meta: string): PlanTestInput['units'] => {
      const source = `it('runs', { meta: { ${meta} } }, () => f())`
      return dataOf(planTestOf({ path: 'a.test.ts', hash: 'h', source, parsed: parsedOf(source, 'a.test.ts'), unitBase: 0, counters: 'c' })).plan.units
    }

    // Act
    const first = unitsFor("steps: 3, stepsReason: 'Slow.', answers: 'tell|a.ts|f|0|x'")
    const edited = unitsFor("steps: 40, stepsReason: 'Slower now.', answers: 'reach|a.ts|f|0|y'")
    const kept = unitsFor("steps: 3, keeps: 'Keep this.'")

    // Assert
    expect({ isSame: JSON.stringify(first) === JSON.stringify(edited), isKeepsRead: JSON.stringify(kept) !== JSON.stringify(unitsFor("steps: 3, keeps: 'Other.'")) }).toEqual({ isSame: true, isKeepsRead: true })
  })

  it('hashes the justifications of options or metadata holding a computed key, which no literal reading can strip', { meta: { steps: 24186 } }, () => {
    const unitsFor = (options: string): PlanTestInput['units'] => {
      const source = `describe('f', ${options}, () => { it('runs', () => f()) })`
      return dataOf(planTestOf({ path: 'a.test.ts', hash: 'h', source, parsed: parsedOf(source, 'a.test.ts'), unitBase: 0, counters: 'c' })).plan.units
    }

    const outside = (reason: string): string => `{ ['k']: 1, meta: { justifies: [{ id: 'a', basis: 'b', reason: '${reason}' }] } }`
    const inside = (reason: string): string => `{ meta: { ['k']: 1, justifies: [{ id: 'a', basis: 'b', reason: '${reason}' }] } }`
    expect(unitsFor(outside('first'))).not.toEqual(unitsFor(outside('second')))
    expect(unitsFor(inside('first'))).not.toEqual(unitsFor(inside('second')))
  })

  it('hashes witness values in ordinary objects that use the same metadata keys', { meta: { steps: 11462 } }, () => {
    const unitsFor = (limit: number): PlanTestInput['units'] => {
      const source = `it('checks the boundary', () => { const input = { meta: { justifies: [${limit}] } }; expect(f(input.meta.justifies[0])).toBe(true) })`
      return dataOf(planTestOf({ path: 'a.test.ts', hash: 'h', source, parsed: parsedOf(source, 'a.test.ts'), unitBase: 0, counters: 'c' })).plan.units
    }

    expect(unitsFor(2)).not.toEqual(unitsFor(1))
  })

  it('hashes the options of a local function named describe', { meta: { steps: 11292 } }, () => {
    const unitsFor = (reason: string): PlanTestInput['units'] => {
      const source = `it('checks the local function', () => { const describe = (_, options) => options; return describe('f', { meta: { justifies: [{ reason: '${reason}' }] } }, () => {}) })`
      return dataOf(planTestOf({ path: 'a.test.ts', hash: 'h', source, parsed: parsedOf(source, 'a.test.ts'), unitBase: 0, counters: 'c' })).plan.units
    }

    expect(unitsFor('first')).not.toEqual(unitsFor('second'))
  })

  it('gives a plan its schema accepts for a source holding every kind of fork, as the runner parses it', { meta: { steps: 59851, stepsReason: 'One plan exercises the runner schema with the supported fork kinds together.' } }, () => {
    const source = [
      'const f = (a: boolean, n: number, xs: number[], o: { k?: { v: number } }, g: () => number) => {',
      '  if (a) n++',
      '  else if (n > 1) { n-- }',
      '  while (n > 9) n--',
      '  for (let i = 0; i < n; i++) xs.push(i)',
      '  for (const x of xs) n += x',
      '  for (const k in o) n += k.length',
      '  do n++; while (n < 0)',
      '  const v = a ? 1 : 2',
      '  const w = a && n > 2 || o.k?.v',
      '  n ||= g()',
      '  switch (n) {',
      '    case 1: return 1',
      '    default: return xs.filter((x) => x > v).length + (w ? 1 : 0)',
      '  }',
      '}',
      'const h = ({ p = 1 } = {}) => p',
      '',
    ].join('\n')
    const { plan } = planOf(source)
    expect([planFileInput.parse(plan), plan.crushes.length > 20]).toEqual([plan, true])
  })

  it("places a for loop's switches in its head, its counted test and its body, each where its code sits", { meta: { steps: 7351 } }, () => {
    const { code } = planOf('const f = (n: number) => {\n  for (let i = 0; i < n; i++) n--\n  return n\n}\n')
    const at = ['let i = (__s(', '__l(0, __p0++) && ((__s(', '; i++) 0, (__s('].map((part) => code.indexOf(part))
    expect([at.every((index) => index >= 0), at.toSorted((left, right) => left - right)]).toEqual([true, at])
  })

  it('leaves unweighed a shift assignment, whose replacement run beside it would shift the value back', { meta: { steps: 11139 } }, () => {
    // Arrange
    const source = 'const f = (n) => {\n  let r = 1n\n  for (let i = 0; i < n; i++) {\n    r <<= 16n\n  }\n  return r\n}\nout.value = f(2)\n'
    const counters = stateOf()
    counters.current = 'instrument-test'
    counters.limit = stepLimitFloor
    const out = { value: 0n }
    const run = compileFunction(planOf(source).code.replace(preludeOf('counters'), '').replace('const __k = [];', ''), ['out', '__k', ...Object.keys(countersOf(counters))])

    // Act
    run(out, [], ...Object.values(countersOf(counters)))

    // Assert
    expect(out.value).toBe(1n << 32n)
  })

  it('reads a getter only once when an equality mutant changes the comparison', { meta: { steps: 5002 } }, () => {
    const counters = stateOf()
    counters.current = 'instrument-test'
    const source = 'const differs = (input) => input.value !== 1\nout.value = differs(input)\n'
    const out = { value: false }
    let reads = 0
    const input = {
      get value(): number {
        reads += 1
        return 1
      },
    }
    const bindings = countersOf(counters)
    const { code, plan } = planOf(source)
    expect(plan.switches.some(({ mutator }) => mutator === 'EqualityOperator')).toBe(true)
    const run = compileFunction(code.replace(preludeOf('counters'), ''), ['out', 'input', ...Object.keys(bindings)])

    run(out, input, ...Object.values(bindings))

    expect([out.value, reads]).toEqual([false, 1])
  })

  it("places a while loop's switches in its counted test and its body", { meta: { steps: 5427 } }, () => {
    const { code } = planOf('const f = (n: number) => {\n  while (n > 1) n--\n  return n\n}\n')
    const at = ['__l(0, __p0++) && ((__s(', '; ) 0, (__s('].map((part) => code.indexOf(part))
    expect([at.every((index) => index >= 0), at.toSorted((left, right) => left - right)]).toEqual([true, at])
  })

  it('shows the judged grouping for operand deletion and power swaps inside another operator', { meta: { steps: 8848 } }, () => {
    const { code, plan } = planOf('const f = (k, a, b, c) => k - a * (b + c)\nconst g = (x, a, b) => x / a ** b\n')
    const replacements = plan.switches.filter(({ mutator, code }) => (mutator === 'OperandDeletion' && code === 'a * (b + c)') || (mutator === 'PowerOperator' && code === 'a ** b'))

    expect(replacements.map(({ replacement }) => replacement)).toEqual(['(a)', '(b + c)', '(a * b)'])
    for (const { index, replacement } of replacements) expect(code).toContain(`__s(${index}) ? ${replacement} :`)
  })

  it('shows a bitwise swap with the grouping it has when judged', { meta: { steps: 3910 } }, () => {
    const { code, plan } = planOf('const f = (x, a, b) => x ^ a & b\n')
    const swap = plan.switches.find(({ mutator, code }) => mutator === 'BitwiseOperator' && code === 'a & b')

    assert(swap)
    expect(swap.replacement).toBe('(a | b)')
    expect(swap.key).toBe(JSON.stringify(['BitwiseOperator', 'a.ts', 'f', 'a & b', 'a | b', 0]))
    expect(code).toContain(`__s(${swap.index}) ? ${swap.replacement} :`)
  })
})

describe('planFileOf mutation settings', () => {
  const plannedOf = (source: string, settings: object = {}): PlannedFile['plan'] => {
    const parsed = parsedOf(source, 'a.ts')
    return plannedFileOf({ path: 'a.ts', hash: 'h', source, parsed, project: new Map([['a.ts', parsed.program]]), ...unplugged, mutation: mutationSettingsInput.parse(settings) }).plan
  }

  it('keeps a ConditionalExpression mutant forcing the left side of a ??, since forcing it to a boolean is no removal a crush makes', { meta: { steps: 4286 } }, () => {
    const replacements = plannedOf('const f = (x: number, y: boolean) => (x > 1) ?? y\n')
      .switches.filter(({ mutator, code }) => mutator === 'ConditionalExpression' && code === 'x > 1')
      .map(({ replacement }) => replacement)
    expect(replacements.toSorted()).toEqual(['(false)', '(true)'])
  })

  it("leaves out a ConditionalExpression mutant forcing a per-item callback's test or one of its operands, which force-fork and drop-operand already force", { meta: { steps: 6892 } }, () => {
    const { switches } = plannedOf("const f = (xs: string[]) => xs.filter((x) => x !== '_' && x !== 'a')\n")
    expect(switches.filter(({ mutator }) => mutator === 'ConditionalExpression').map(({ code, replacement }) => `${code} ${replacement}`)).toEqual([])
  })

  it('keeps a mutant of another mutator on a fork test, since only a ConditionalExpression mutant repeats the crush forcing it', { meta: { steps: 4485 } }, () => {
    const { switches } = plannedOf('const f = (a: boolean) => {\n  if (true) return a\n  return !a\n}\n')
    expect(switches.filter(({ mutator, code }) => mutator === 'BooleanLiteral' && code === 'true').map(({ replacement }) => replacement)).toEqual(['(false)'])
  })

  it('makes no switch and no crush inside a call the settings exclude, or inside a call to what one returned', { meta: { steps: 8744 } }, () => {
    const plan = plannedOf("const card = cva('base')\nconst f = (x: boolean) => cva(x ? 'a' : 'b')\nconst g = (x: boolean) => card(x ? 'c' : 'd')\n", { excludedCalls: ['cva'] })
    expect({ switches: plan.switches.map(({ code }) => code), crushes: plan.crushes.map(({ code }) => code) }).toEqual({ switches: [], crushes: [] })
  })

  it('plans no fork point inside a call the settings exclude, so its sides never count toward cov', { meta: { steps: 5469 } }, () => {
    const plan = plannedOf("const f = (x: boolean, y: boolean) => (y ? cva(x ? 'a' : 'b') : '')\n", { excludedCalls: ['cva'] })
    expect(plan.points.map(({ kind }) => kind)).toEqual(['ternary'])
  })

  it("matches an excluded call's name by a pattern whose `*` stands for any run of characters", { meta: { steps: 3684 } }, () => {
    const plan = plannedOf("const f = (x: boolean) => buttonVariants(x ? 'a' : 'b')\n", { excludedCalls: ['*Variants'] })
    expect(plan.switches.length + plan.crushes.length).toBe(0)
  })

  it('makes no switch and no crush inside the value of a property the settings exclude', { meta: { steps: 6382 } }, () => {
    const plan = plannedOf("const f = (x: boolean, y: boolean) => ({ tone: x ? 'a' : 'b', size: y ? 1 : 2 })\n", { excludedProps: ['tone'] })
    expect(plan.crushes.map(({ code }) => code)).toEqual(['y', 'y'])
  })

  it("judges one edit that two mutators make once, by the StrykerJS mutator, which crush's own mutators give way to", { meta: { steps: 1913 } }, () => {
    const { switches } = plannedOf('const f = (): boolean => true\n')
    expect(switches.filter(({ replacement }) => replacement === '(false)').map(({ mutator }) => mutator)).toEqual(['BooleanLiteral'])
  })

  it('counts the sites the settings exclude', { meta: { steps: 3548 } }, () => {
    // `x + 1` takes an ArithmeticOperator, a NumberLiteral and two OperandDeletion mutants, all inside the excluded value.
    expect(plannedOf('const f = (x: number) => ({ tone: x + 1 })\n', { excludedProps: ['tone'] }).left).toEqual({ excluded: 4, overlap: 0 })
  })

  it('counts the sites another site repeats', { meta: { steps: 1913 } }, () => {
    expect(plannedOf('const f = (): boolean => true\n').left).toEqual({ excluded: 0, overlap: 1 })
  })

  it('leaves out each mutator the settings exclude, with the default leaving out the mutators that are off by default', { meta: { steps: 14960 } }, () => {
    const source = 'const f = function* (s: string) {\n  yield s + "x"\n}\n'
    const hasOf = (settings: object, mutator: string): boolean => plannedOf(source, settings).switches.some((site) => site.mutator === mutator)
    expect([hasOf({}, 'YieldValue'), hasOf({ excludedMutators: [] }, 'YieldValue'), hasOf({ excludedMutators: ['StringLiteral'] }, 'StringLiteral'), hasOf({}, 'StringLiteral')]).toEqual([false, true, false, true])
  })

  it('makes no outcome mutant when the settings turn outcomes off', { meta: { steps: 7056 } }, () => {
    const source = 'const f = (n: number) => {\n  return n + 1\n}\n'
    const outcomesOf = (settings: object): number => plannedOf(source, settings).switches.filter(({ mutator }) => mutator === 'Outcome').length
    expect([outcomesOf({}), outcomesOf({ outcomes: false })]).toEqual([1, 0])
  })

  it('keeps an outcome mutant whose edit another mutator also makes, since outcomes stand apart', { meta: { steps: 2535 } }, () => {
    const { switches } = plannedOf('const f = (): boolean => {\n  return false\n}\n')
    const turning = switches.filter(({ replacement }) => replacement === '(true)').map(({ mutator }) => mutator)
    expect(turning.toSorted()).toEqual(['BooleanLiteral', 'Outcome'])
  })

  it('leaves SyncIteration off unless the settings turn it on', { meta: { steps: 10014 } }, () => {
    const source = 'const f = async (xs: number[]) => {\n  for await (const x of xs) g(x)\n}\n'
    const hasOf = (settings: object): boolean => plannedOf(source, settings).switches.some(({ mutator }) => mutator === 'SyncIteration')
    expect([hasOf({}), hasOf({ excludedMutators: [] })]).toEqual([false, true])
  })

  it('escapes every character a regular expression reads as more than itself, and no other', { meta: { steps: 0 } }, () => {
    expect('a.b*c(d)'.replace(regexSpecialPattern, '\\$&')).toBe('a\\.b*c\\(d\\)')
  })

  it('refuses a mutator name no mutator has, naming the ones it takes', { meta: { steps: 0 } }, () => {
    expect(mutationSettingsInput.safeParse({ excludedMutators: ['Nope'] }).success).toBe(false)
  })
})

describe('planFileOf fork plugins', () => {
  it("shows the plugin's declared removal while the judge runs its rendered replacement", { meta: { steps: 4955 } }, () => {
    const helper = 'export const need = (value: number, name: string): number => value ?? Number(name)\n'
    const source = "import { need } from './need.ts'\nexport const f = (v: number) => need(v, 'v')\n"
    const parsed = parsedOf(source, 'a.ts')
    const project = new Map([
      ['a.ts', parsed.program],
      ['need.ts', parsedOf(helper, 'need.ts').program],
    ])
    const plugin = { name: 'need', export: { module: 'need.ts', name: 'need' }, arity: 2, removals: ['$0'] }

    const { code, plan } = plannedFileOf({ path: 'a.ts', hash: 'h', source, parsed, project, ...unplugged, forkPlugins: { plugins: [plugin], resolve: (_, specifier) => specifier.slice(2) } })

    const site = plan.switches.find(({ mutator }) => mutator === 'Plugin')
    assert(site)
    expect(site.replacement).toBe('((v))')
    expect(code).toContain(`__s(${site.index}) ? (((__a0, __a1) => ((__a0)))(v, 'v')) :`)
  })
})
