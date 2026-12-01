import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a coercion call drops', { meta: { steps: 1197 } }, () => {
    expect(mutantsOf('Coercion', 'x = String(a)')).toEqual(['x = a'])
  })

  it('a coercion in a fork test is read as a boolean either way', { meta: { steps: 1479 } }, () => {
    expect(mutantsOf('Coercion', 'if (Number(a)) f()')).toEqual([])
  })

  it('a coercion of two arguments stays', { meta: { steps: 1379 } }, () => {
    expect(mutantsOf('Coercion', 'x = String(a, b)')).toEqual([])
  })

  it('a coercion of a spread stays', { meta: { steps: 1350 } }, () => {
    expect(mutantsOf('Coercion', 'x = String(...a)')).toEqual([])
  })

  it('a coercion with no argument stays', { meta: { steps: 984 } }, () => {
    expect(mutantsOf('Coercion', 'x = String()')).toEqual([])
  })

  it('a call of another name is no coercion', { meta: { steps: 1166 } }, () => {
    expect(mutantsOf('Coercion', 'x = f(a)')).toEqual([])
  })

  it('a type guard arrow keeps its Boolean', { meta: { steps: 2251 } }, () => {
    expect(mutantsOf('Coercion', 'const g = (a): a is B => Boolean(a)')).toEqual([])
  })

  it('a type guard function keeps the Boolean it returns', { meta: { steps: 2309 } }, () => {
    expect(mutantsOf('Coercion', 'function g(a): a is B { return Boolean(a) }')).toEqual([])
  })

  it('a Boolean outside a return or arrow body drops', { meta: { steps: 1374 } }, () => {
    expect(mutantsOf('Coercion', 'x = [Boolean(a)]')).toEqual(['x = [a]'])
  })

  it('a type guard drops a String it gives, which is no Boolean', { meta: { steps: 2261 } }, () => {
    expect(mutantsOf('Coercion', 'const g = (a): a is B => String(a)')).toEqual(['const g = (a): a is B => a'])
  })
})
