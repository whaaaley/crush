import { describe, expect, it } from 'vite-plus/test'
import { kindsOf, mutantsOf } from './mutators.testing.ts'

describe('kinds', () => {
  it("a case's removed statements are switched as statements", { meta: { steps: 1501 } }, () => {
    expect(kindsOf('ConditionalExpression', 'switch (x) { case 1: f() }')).toEqual(['statements'])
  })

  it("a for loop's inserted test is switched as an expression", { meta: { steps: 617 } }, () => {
    expect(kindsOf('ConditionalExpression', 'for (;;) {}')).toEqual(['expression'])
  })
})

describe('mutants', () => {
  it('a case emptied from its colon skips the colon a comment before it writes', { meta: { steps: 1560 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'switch (x) { case a /* : */ : f() }')).toEqual(['switch (x) { case a /* : */ : }'])
  })

  it("a for with no test takes false after its init's semicolon, skipping one a comment writes", { meta: { steps: 1294 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'for (let i = 0 /* ; */;; ) {}')).toEqual(['for (let i = 0 /* ; */;false; ) {}'])
  })

  it('a comparison outside a test is forced each way', { meta: { steps: 1269 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'x = a < b')).toEqual(['x = true', 'x = false'])
  })

  it("a comparison in a fork test is the fork pass's", { meta: { steps: 1554 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'if (a < b) f()')).toEqual([])
  })

  it('an operand of && is forced only true', { meta: { steps: 1719 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'x = a < b && c')).toEqual(['x = true', 'x = false', 'x = true && c'])
  })

  it('arithmetic is no boolean', { meta: { steps: 1236 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'x = a + b')).toEqual([])
  })

  it('a default loses its statements', { meta: { steps: 1272 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'switch (x) { default: f() }')).toEqual(['switch (x) { default: }'])
  })

  it('an empty case has nothing to lose', { meta: { steps: 913 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'switch (x) { case 1: }')).toEqual([])
  })

  it('a for with no test gains false', { meta: { steps: 1002 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'for (;;) f()')).toEqual(['for (;false;) f()'])
  })

  it("a for with a test is the fork pass's", { meta: { steps: 1236 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'for (;a;) f()')).toEqual([])
  })

  it('a case test is no fork test, so its comparison is forced', { meta: { steps: 1993 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'switch (x) { case a < b: f() }')).toEqual(['switch (x) { case a < b: }', 'switch (x) { case true: f() }', 'switch (x) { case false: f() }'])
  })

  it('a comparison in a fork side is outside its test, so it is forced', { meta: { steps: 1705 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'if (a) x = b < c')).toEqual(['if (a) x = true', 'if (a) x = false'])
  })

  it('a case test holding a colon keeps its statements removed after its own colon', { meta: { steps: 2216 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'switch (x) { case a ? b : c: f() }')).toEqual(['switch (x) { case a ? b : c: }'])
  })

  it('a case loses every statement, not only its last', { meta: { steps: 2077 } }, () => {
    expect(mutantsOf('ConditionalExpression', 'switch (x) { case 1: f(); g() }')).toEqual(['switch (x) { case 1: }'])
  })

  it('a for init holding a semicolon gains false after it', { meta: { steps: 1470 } }, () => {
    expect(mutantsOf('ConditionalExpression', "for (s = ';';;) f()")).toEqual(["for (s = ';';false;) f()"])
  })
})
