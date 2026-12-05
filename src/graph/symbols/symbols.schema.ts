import { z } from 'zod'
import { reachAsks, reachKinds } from '../../crush.tables.ts'
import { decodeReachKey, reachFile, reachName } from './keys.ts'

export const reachKeyOutput = z.string().refine((key) => decodeReachKey(key) !== null, 'Invalid reach key')

// One node of the whole-project graph as the record keeps it.
export const reachNodeOutput = z.object({
  key: reachKeyOutput,
  file: reachFile,
  kind: z.enum(reachKinds),
  name: reachName,
  line: z.number().int().positive(),
  parsed: z.boolean(),
  ask: z.enum(reachAsks),
  alongside: z.string().max(65_536),
  onlyTests: z.string().max(1_048_576),
  sharedTests: z.string().max(1_048_576),
  unnamedTests: z.string().max(1_048_576),
  patternTests: z.string().max(1_048_576),
})

export type ReachNodeOutput = z.infer<typeof reachNodeOutput>
export type ReachEdgeOutput = { fromKey: string; toKey: string }
