import { describe, expect, it } from 'vite-plus/test'
import { safe, safeAsync } from './safe.ts'

const thrownErrorOf = (message: string): string | undefined => {
  return safe(() => {
    throw new Error(message)
  }).error?.message
}

const thrownValueOf = (value: string): string | undefined => {
  return safe(() => {
    throw value
  }).error?.message
}

describe('errors', () => {
  it('a thrown Error keeps its message', { meta: { steps: 1 } }, () => {
    expect(thrownErrorOf('boom')).toEqual('boom')
  })
})

describe('values', () => {
  it('a thrown non-Error is wrapped with its text as the message', { meta: { steps: 1 } }, () => {
    expect(thrownValueOf('boom')).toEqual('boom')
  })

  it('a thrown undefined reads as its text, never as an empty message', { meta: { steps: 1, answers: 'tell|src/utils/safe.ts|toError|0|String(thrown)' } }, () => {
    expect(
      safe(() => {
        throw undefined
      }).error?.message,
    ).toBe('undefined')
  })

  it('a thrown value with no string conversion reads as a value with no text, never throwing in its place', { meta: { steps: 1 } }, () => {
    expect(
      safe(() => {
        throw Object.create(null)
      }).error?.message,
    ).toBe('a thrown value with no text')
  })

  it('a thrown non-Error keeps the value itself as its cause', { meta: { steps: 1 } }, () => {
    const thrown = { code: 7 }
    expect(
      safe(() => {
        throw thrown
      }).error?.cause,
    ).toBe(thrown)
  })

  it('a thrown revoked proxy, whose prototype cannot be read, reads as a value with no text', { meta: { steps: 1 } }, () => {
    const { proxy, revoke } = Proxy.revocable({}, {})
    revoke()
    expect(
      safe(() => {
        throw proxy
      }).error?.message,
    ).toBe('a thrown value with no text')
  })
})

describe('safeAsync', () => {
  it('gives what a promise resolves to', { meta: { steps: 0 } }, async () => {
    expect(await safeAsync(async () => 1)).toEqual({ data: 1, error: null })
  })

  it('gives the error a promise rejects with', { meta: { steps: 1 } }, async () => {
    const { error } = await safeAsync(() => {
      throw new Error('no')
    })
    expect(error?.message).toBe('no')
  })

  it('wraps a thrown value that is no error so every caller has a message', { meta: { steps: 1 } }, async () => {
    const { error } = await safeAsync(() => Promise.reject(5))
    expect([error instanceof Error, error?.message]).toEqual([true, '5'])
  })
})
