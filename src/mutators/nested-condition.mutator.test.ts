import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it("keeps a nested if's tests grouped, so a comma test stays one test", { meta: { steps: 3697 } }, () => {
    expect(mutantsOf('NestedCondition', 'if ((s.push(1), a)) { if ((s.push(2), b)) f() }')).toEqual(['if ((s.push(1), a) || (s.push(2), b)) f()'])
  })

  it('an if holding only another if swaps to one if over both tests joined by ||', { meta: { steps: 1734 } }, () => {
    expect(mutantsOf('NestedCondition', 'if (a) {\n  if (b) f()\n}')).toEqual(['if ((a) || (b)) f()'])
  })

  it('a nested if with an else on either is left alone, since it runs code && would not', { meta: { steps: 4590 } }, () => {
    expect([mutantsOf('NestedCondition', 'if (a) { if (b) f() } else g()'), mutantsOf('NestedCondition', 'if (a) { if (b) f(); else g() }')]).toEqual([[], []])
  })
})
