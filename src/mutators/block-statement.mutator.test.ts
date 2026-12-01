import { describe, expect, it } from 'vite-plus/test'
import { kindsOf, mutantsOf } from './mutators.testing.ts'

describe('kinds', () => {
  it('an emptied block is switched as a block', { meta: { steps: 1516 } }, () => {
    expect(kindsOf('BlockStatement', 'const f = () => { g() }')).toEqual(['block'])
  })
})

describe('mutants', () => {
  it('a fork side is left to force-fork', { meta: { steps: 1280 } }, () => {
    expect(mutantsOf('BlockStatement', 'if (a) { g() }')).toEqual([])
  })

  it('an empty block stays', { meta: { steps: 663 } }, () => {
    expect(mutantsOf('BlockStatement', 'function f() {}')).toEqual([])
  })

  it('a body holding only a directive stays, as Stryker reads it empty', { meta: { steps: 1295 } }, () => {
    expect(mutantsOf('BlockStatement', "f = function () { 'use strict' }")).toEqual([])
  })

  it('a constructor keeping super first for a field stays', { meta: { steps: 2619 } }, () => {
    expect(mutantsOf('BlockStatement', 'class A extends B { x = 1; constructor() { super() } }')).toEqual([])
  })

  it('a constructor keeping super first for a parameter property stays', { meta: { steps: 2396 } }, () => {
    expect(mutantsOf('BlockStatement', 'class A extends B { constructor(private x) { super() } }')).toEqual([])
  })

  it('a constructor with no field or parameter property empties', { meta: { steps: 2084 } }, () => {
    expect(mutantsOf('BlockStatement', 'class A extends B { constructor() { super() } }')).toEqual(['class A extends B { constructor() {} }'])
  })

  it('a block outside any function empties', { meta: { steps: 870 } }, () => {
    expect(mutantsOf('BlockStatement', '{ f() }')).toEqual(['{}'])
  })

  it('a constructor with a field but no super call of its own empties', { meta: { steps: 4619 } }, () => {
    expect(mutantsOf('BlockStatement', 'class C extends B { constructor() { super() } } class A extends B { x = 1; constructor() { f() } }')).toEqual([
      'class C extends B { constructor() {} } class A extends B { x = 1; constructor() { f() } }',
      'class C extends B { constructor() { super() } } class A extends B { x = 1; constructor() {} }',
    ])
  })

  it('a constructor with a plain parameter empties', { meta: { steps: 2444 } }, () => {
    expect(mutantsOf('BlockStatement', 'class A extends B { constructor(a) { super(a) } }')).toEqual(['class A extends B { constructor(a) {} }'])
  })

  it('a string holding super( is no super call, so a method keeps its block emptied', { meta: { steps: 2812 } }, () => {
    expect(mutantsOf('BlockStatement', "class A extends B { x = 1; m() { f('super(') } }")).toEqual(['class A extends B { x = 1; m() {} }'])
  })

  it('a field with no initializer leaves the constructor free to empty', { meta: { steps: 2452 } }, () => {
    expect(mutantsOf('BlockStatement', 'class A extends B { x; constructor() { super() } }')).toEqual(['class A extends B { x; constructor() {} }'])
  })
})
