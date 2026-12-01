import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { depth, enter, leave } from './stack.ts'

it('is empty outside every suite', () => {
  expect(depth()).toBe(0)
})

describe('inner', () => {
  beforeEach(() => {
    enter('a')
  })

  afterEach(() => {
    leave('a')
  })

  it('is one deep inside the suite', () => {
    expect(depth()).toBe(1)
  })
})
