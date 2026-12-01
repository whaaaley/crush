import { describe, expect, it } from 'vite-plus/test'
import { codePathWalker } from '../graph/cfg/code-paths/analyzer.ts'
import { resolvedOf, scopeWalker } from '../graph/cfg/scopes/scopes.ts'
import { parsedAsModule } from './parity.operations.ts'
import { eslintCodePathsOf, eslintScopesOf, portCodePathsOf, portScopesOf } from './views.ts'

const ports = { codePathWalker, scopeWalker, resolvedOf }

const source = 'let a = 1\nconst f = (b) => { if (b) return a; a = b }\nf(a)'

describe('All Parity Views Tests', () => {
  it("the ports' code paths match ESLint's on a module", { meta: { steps: 2885 } }, () => {
    const { program } = parsedAsModule(source, 'a.js')
    const ours = portCodePathsOf(ports, program)
    expect(eslintCodePathsOf({ program, source, path: 'a.js' }).data).toEqual(ours)
  })

  it("the ports' scopes match eslint-scope's on a module", { meta: { steps: 2433 } }, () => {
    const { program } = parsedAsModule(source, 'a.js')
    const ours = portScopesOf(ports, program)
    expect(eslintScopesOf(program)).toEqual(ours)
  })

  it('a scope lists each reference by its name, whether it reads or writes, its place and its definition', { meta: { steps: 411 } }, () => {
    const { program } = parsedAsModule('let a = 1\na', 'a.js')
    expect(portScopesOf(ports, program)).toEqual([['global'], ['module', 'aW@4>Variable@4', 'aR@10>Variable@4']])
  })

  it('a chain nested deeper than the call stack is walked to its end', { meta: { steps: 1820868, stepsReason: 'a recursive walk survives about 7,000 levels, so only a chain 10,000 deep proves the walk keeps its own stack' } }, () => {
    const { program } = parsedAsModule(`let a = 1\nexport const b = ${'a + '.repeat(10_000)}a`, 'a.js')
    expect(portCodePathsOf(ports, program)).toEqual([['s1_1>']])
  })
})
