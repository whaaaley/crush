import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { build, close, handlers } from './hooks.ts'

let built = 0

beforeAll(() => {
  built = build(3)
})

describe('hooks', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  afterAll(() => {
    close(['open'])
  })

  it('builds thirty', () => {
    expect(built).toBe(30)
  })

  it('times out to idle', () => {
    expect(handlers.timeout()).toEqual({ status: 'idle' })
  })
})
