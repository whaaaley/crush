import { describe, expect, it } from 'vite-plus/test'
import { parsedOf } from '../../utils/ast.testing.ts'
import { dataOf } from '../../utils/safe.testing.ts'
import { bindingKey, functionKey } from './keys.ts'
import { pathsOf } from '../cfg/paths.ts'
import { certainReadsOf } from './reads.ts'

describe('certainReadsOf', () => {
  // Whether `word`, with this body, reads `p` on every way to its return.
  const isCertain = (body: string): boolean => {
    const source = `const p = /a/\nfunction word(x) { ${body} }`
    const reads = certainReadsOf('a.ts', dataOf(pathsOf(parsedOf(source, 'a.ts'))))
    return reads.some(({ from, to }) => from === functionKey('a.ts', source.indexOf('function word')) && to === bindingKey('a.ts', source.indexOf('p =')))
  }

  it('finds a read that every return comes after, past a call that may throw or a fork whose sides both read', { meta: { steps: 0 } }, () => {
    const bodies = ['return p.test(x)', 'const y = x(); return y.match(p)', 'if (p.test(x)) return 1; return 2', 'return x ? p.test(1) : p.test(2)', 'if (!x) throw 1; return p', 'x.replace(p, 1)']
    expect(bodies.map(isCertain)).toEqual(bodies.map(() => true))
  })

  it('leaves out a read some return goes past, or nothing reaches', { meta: { steps: 0 } }, () => {
    const bodies = ['if (x) return 1; return p', 'return x && p', 'return x?.match(p)', 'for (const y of x) y.match(p)', 'while (x()) p.test(1)', 'return 1; p', 'p = 1']
    expect(bodies.map(isCertain)).toEqual(bodies.map(() => false))
  })

  it('leaves out every read of a function with a `try`, which can swallow a throw before the read', { meta: { steps: 0 } }, () => {
    const bodies = ['try { return x().match(p) } catch { return 1 }', 'try { x() } catch { return 1 } return p', 'try { return p } finally { x() }']
    expect(bodies.map(isCertain)).toEqual([false, false, false])
  })

  it('leaves out a read in code the function only makes, and one of a parameter of the same name', { meta: { steps: 0 } }, () => {
    const bodies = ['return () => p', 'return class { a = p }', 'return class { accessor a = p }', 'return class extends x { constructor() { super(p) } }', 'const q = (p) => p; return q(1)']
    expect(bodies.map(isCertain)).toEqual([false, false, false, false, false])
  })
  it('never takes what the module reads as it loads for a read of the function it starts with', { meta: { steps: 0 } }, () => {
    const source = 'function word() { return 1 }\nconst p = /a/\nconst source = p.source'
    expect(certainReadsOf('a.ts', dataOf(pathsOf(parsedOf(source, 'a.ts'))))).toEqual([])
  })
})
