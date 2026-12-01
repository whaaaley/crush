import { z } from 'zod'
import { questionId } from '../questions/questions.schema.ts'

// Matches a basis, a sha-256 hash in hex as the report prints it.
export const basisPattern = /^[0-9a-f]{64}$/

export const justificationInput = z.object({
  id: questionId,
  basis: z.union([z.string().regex(basisPattern), z.literal('refresh')]),
  reason: z.string().trim().min(1).max(1024),
})

export const justificationList = z.array(justificationInput)

export type Justification = z.infer<typeof justificationInput>
export const locatedJustificationInput = justificationInput.extend({ path: z.string(), position: z.string().optional() })
export type LocatedJustification = z.infer<typeof locatedJustificationInput>
