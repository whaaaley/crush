import { describe, expect, it } from 'vite-plus/test'
import { mutationSettingsInput, offMutatorNames } from './instrument.schema.ts'

describe('mutationSettingsInput', () => {
  it('leaves the off-by-default mutators out and runs outcome mutants unless a project says otherwise', { meta: { steps: 0 } }, () => {
    expect(mutationSettingsInput.parse({})).toEqual({ excludedMutators: [...offMutatorNames], outcomes: true, excludedCalls: [], excludedProps: [] })
  })
})
