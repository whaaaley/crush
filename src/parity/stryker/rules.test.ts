import { join } from 'node:path'
import { assert, describe, expect, it } from 'vite-plus/test'
import type { Context } from '../../mutators/mutator.ts'
import type { Parsed } from '../../utils/ast.ts'
import { portsIn } from './edges/ports.ts'
import { decidesPerItem, errorClassPattern, inForkTest, isDiagnostic } from './rules.ts'
import { scanOf } from './sides.ts'

const ports = await portsIn(join(import.meta.dirname, '../..'))

type ContextsInput = { source: string; path?: string; project?: Record<string, string>; text: string }

// The contexts crush's walk gives every node whose text is `text`, in a file of a project of other files.
const contextsOf = ({ source, path = '/p/a.ts', project = {}, text }: ContextsInput): Context[] => {
  const { data: scan, error } = scanOf({ source, path, ports, resolveImport: () => null })
  assert(scan, error?.message)
  const parsedProject = (other: string, code: string): readonly [string, Parsed['program']] => {
    const { data: parsed, error: parseError } = ports.parse(code, other)
    assert(parsed, parseError?.message)
    return [other, parsed.program]
  }

  const others = Object.entries(project).map(([other, code]) => parsedProject(other, code))
  const around = { ...scan.around, project: new Map([...scan.around.project, ...others]) }
  const found: Context[] = []
  ports.walk(scan.program, (visit) => {
    if (source.slice(visit.node.start, visit.node.end) === text) found.push({ ...visit, ...around, ancestors: [...visit.ancestors] })
  })
  return found
}

const firstOf = (input: ContextsInput): Context => {
  const [first] = contextsOf(input)
  assert(first, `no node ${input.text}`)
  return first
}

describe('errorClassPattern', () => {
  it('matches a name ending in Error, and no name that only starts with it', { meta: { steps: 0 } }, () => {
    expect(['Error', 'RangeError', 'ErrorCode'].map((name) => errorClassPattern.test(name))).toEqual([true, true, false])
  })
})

describe('inForkTest', () => {
  it('holds for a node inside an if, loop or ternary test', { meta: { steps: 8096 } }, () => {
    expect(['if (a < b) f()', 'while (a < b) f()', 'x = a < b ? 1 : 2', 'for (; a < b;) f()', 'do f(); while (a < b)'].map((source) => inForkTest(firstOf({ source, text: 'a < b' })))).toEqual([true, true, true, true, true])
  })

  it('fails for a node in a fork side or outside any fork', { meta: { steps: 3798 } }, () => {
    expect(['if (c) x = a < b', 'x = a < b', 'switch (a < b) {}'].map((source) => inForkTest(firstOf({ source, text: 'a < b' })))).toEqual([false, false, false])
  })
})

describe('decidesPerItem', () => {
  it('holds for a callback handed to a per-item method', { meta: { steps: 10920 } }, () => {
    expect(['filter', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex'].map((method) => decidesPerItem(firstOf({ source: `xs.${method}((x) => x)`, text: '(x) => x' }).parent))).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ])
  })

  it('fails for a callback handed to any other call', { meta: { steps: 4425 } }, () => {
    expect(['xs.map((x) => x)', 'f((x) => x)', 'xs[filter]((x) => x)'].map((source) => decidesPerItem(firstOf({ source, text: '(x) => x' }).parent))).toEqual([false, false, false])
  })
})

describe('isDiagnostic', () => {
  it('holds for a string inside a throw or an error class being built', { meta: { steps: 2874 } }, () => {
    expect(["throw 'a'", "x = new RangeError('a')", "x = Error('a')"].map((source) => isDiagnostic(firstOf({ source, text: "'a'" })))).toEqual([true, true, true])
  })

  it('fails for a string in a member-named error class or no error at all', { meta: { steps: 2661 } }, () => {
    expect(["x = new errors.Error('a')", "x = f('a')"].map((source) => isDiagnostic(firstOf({ source, text: "'a'" })))).toEqual([false, false])
  })

  it('holds for a string handed to a parameter the named function reads only to build an error', { meta: { steps: 4313 } }, () => {
    const source = "const need = (v, what) => { if (!v) throw new Error(what) }\nconst f = () => need(1, 'a')\n"
    expect(isDiagnostic(firstOf({ source, text: "'a'" }))).toBe(true)
  })

  it('fails for a string handed to a parameter the function also reads elsewhere', { meta: { steps: 4411 } }, () => {
    const source = "const label = (what) => { if (!what) throw new Error(what); return what }\nconst f = () => label('a')\n"
    expect(isDiagnostic(firstOf({ source, text: "'a'" }))).toBe(false)
  })

  it('holds for a string handed to such a function imported from another file of the project', { meta: { steps: 2535 } }, () => {
    const source = "import { need } from './need.ts'\nconst f = () => need(1, 'a')\n"
    const project = { '/p/need.ts': 'export const need = (v, what) => { if (!v) throw new Error(what) }\n' }
    expect(isDiagnostic(firstOf({ source, project, text: "'a'" }))).toBe(true)
  })
})
