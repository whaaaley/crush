import { z } from 'zod'

// The folder a Stryker parity run walks, the crush `src` folder whose ports it checks, and whether it prints every port bug of a file rather than its first, as `vite.config.ts` provides them on the `parity:stryker` project from the caller's environment.
export const strykerParityInput = z.object({
  folder: z.string().min(1, 'strykerFolder names no folder to check, so set it in vite.config.ts and run `vp run parity:stryker`').max(2048),
  ports: z.string().min(1).max(2048),
  every: z.stringbool({ error: 'strykerEvery in vite.config.ts must be `true` or `false`' }),
})
