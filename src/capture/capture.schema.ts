import { z } from 'zod'
import { callOutcomes, forkSides } from '../crush.tables.ts'

// One step a captured call took: its number in its file's one sequence of steps, a fork side by its site's key, and how many times running the call took it there.
export const callStepInput = z.object({
  step: z.number().int().positive(),
  siteKey: z.string().min(1).max(1_048_576),
  side: z.enum(forkSides),
  passes: z.number().int().positive(),
})

export type CallStep = z.infer<typeof callStepInput>

// One call a baseline kept of an export, in the order the file's calls began: the place of the kept call it ran inside, null for one straight from the test, each argument and the result as snapshots, `uncloned` where none was kept, and the steps it took itself.
const exportCallInput = z.object({
  exportKey: z.string().min(1).max(4096),
  testKey: z.string().min(1).max(4096),
  parent: z.number().int().nonnegative().nullable(),
  depth: z.number().int().nonnegative(),
  args: z.array(z.unknown()),
  outcome: z.enum(callOutcomes),
  result: z.unknown(),
  thrownAt: z.string().min(1).max(4096).nullable(),
  steps: z.array(callStepInput),
  isPathCut: z.boolean(),
})

export type ExportCallInput = z.infer<typeof exportCallInput>

// One stored call as the record hands it back, under the test file whose baseline made it, at its place in that file's calls, with its whole path: its own steps and those of every call it made, in step order, cut when any of those calls was cut.
export const exportCallOutput = exportCallInput.extend({
  file: z.string().min(1).max(4096),
  position: z.number().int().nonnegative(),
  path: z.array(callStepInput),
})

export type ExportCallOutput = z.infer<typeof exportCallOutput>
