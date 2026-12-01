import { describe, expect, it } from 'vite-plus/test'
import { sameCode } from './equivalence.ts'

describe('sameCode', () => {
  it('treats code differing only by parentheses precedence already implies as the same', { meta: { steps: 565 } }, () => {
    expect(sameCode('(3 / 5) / ((2 * 2) / 34)', '3 / 5 / (2 * 2 / 34)')).toBe(true)
  })

  it('treats a regrouped expression as different code', { meta: { steps: 437 } }, () => {
    expect(sameCode('(a + b) * c', 'a + b * c')).toBe(false)
  })

  it('treats a chain of one logical operator as the same however it nests', { meta: { steps: 401 } }, () => {
    expect(sameCode('a && (b && c)', 'a && b && c')).toBe(true)
  })

  it('keeps a mixed logical chain grouped as written', { meta: { steps: 437 } }, () => {
    expect(sameCode('a || (b && c)', '(a || b) && c')).toBe(false)
  })

  it('treats quote style, a lone arrow parameter and layout as the same', { meta: { steps: 632 } }, () => {
    expect(sameCode("f((x) => x === 'a')", 'f(x => x === "a");')).toBe(true)
  })

  it('treats regex flags in any order as the same, and a different pattern as different', { meta: { steps: 346 } }, () => {
    expect([sameCode('/a/gi', '/a/ig'), sameCode('/a b/', '/ab/')]).toEqual([true, false])
  })

  it('treats code either side cannot parse as different', { meta: { steps: 188 } }, () => {
    expect(sameCode('a - -b', 'a--b')).toBe(false)
  })

  it('reads a block of statements as well as an expression', { meta: { steps: 691 } }, () => {
    expect(sameCode('{ if (a) { return (b) } }', '{\n  if (a) {\n    return b;\n  }\n}')).toBe(true)
  })

  it('calls no two pieces the same when neither parses, since neither has a tree', { meta: { steps: 8 } }, () => {
    expect(sameCode('a +', 'a +')).toBe(false)
  })
})
