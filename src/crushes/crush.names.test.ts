import { describe, expect, it } from 'vite-plus/test'
import { crushNames } from './crush.names.ts'
import { crushes } from './crushes.ts'

describe('crushNames', () => {
  it('names every crush in the order the registry lists them', { meta: { steps: 0 } }, () => {
    expect(crushes.map(({ name }) => name)).toEqual([...crushNames])
  })
})
