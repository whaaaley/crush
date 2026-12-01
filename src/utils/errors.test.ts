import { describe, expect, it } from 'vite-plus/test'
import { CrushError, failed, thrownToVitest } from './errors.ts'

describe('failed', () => {
  it('gives no data and a crush error carrying the message under its own name', { meta: { steps: 0 } }, () => {
    const { data, error } = failed('no record')
    expect([data, error instanceof CrushError, error.message, error.name]).toEqual([null, true, 'no record', 'CrushError'])
  })
})

describe('thrownToVitest', () => {
  it('throws the very error it is handed', { meta: { steps: 0 } }, () => {
    const error = new CrushError('refused')
    expect(() => thrownToVitest(error)).toThrow(error)
  })
})
