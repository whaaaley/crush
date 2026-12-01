import { describe, expect, it } from 'vite-plus/test'
import { mutatorNames } from '../mutators/mutator.names.ts'
import { mutators } from '../mutators/mutators.ts'
import { crushNames } from './crush.names.ts'
import { crushes } from './crushes.ts'

describe('crushNames', () => {
  it('names every crush the registry wires, in its order, so the record checks exactly those', { meta: { steps: 0 } }, () => {
    expect(crushes.map(({ name }) => name)).toEqual([...crushNames])
  })
})

describe('mutatorNames', () => {
  it('names every mutator the registry wires, in its order, so the record checks exactly those', { meta: { steps: 0 } }, () => {
    expect(mutators.map(({ name }) => name)).toEqual([...mutatorNames])
  })
})
