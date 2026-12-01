import { CrushError } from './errors.ts'

// What one walk found broken, returned once the walk is done.
export type Faults = { error: CrushError | null }

export const noFaults = (): Faults => ({ error: null })

// A value the code around it always holds, as a fork its own walk opened.
// A bug in crush that leaves it missing is kept as the walk's first error, so the walk runs to its end on a copy of a stand-in and returns that error rather than a wrong answer.
export const heldOr = <T extends object>(faults: Faults, value: T | null | undefined, standIn: T, what: string): T => {
  if (value) return value
  faults.error ??= new CrushError(`no ${what}`)
  return structuredClone(standIn)
}
