import type { Justification } from '../justify/justify.schema.ts'

// The runner reads each off a test's options, so a test names the question it answers, why it stays though nothing needs it, and the steps it takes with why a heavy one needs them.
// A consumer with its own vite-plus install extends its own TaskMeta with these, since crush's own extension in provided.d.ts reaches only crush's install.
export type CrushTaskMeta = {
  answers?: string | string[]
  justifies?: Justification[]
  keeps?: string
  steps?: number
  stepsReason?: string
}
