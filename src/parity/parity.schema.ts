import { z } from 'zod'

// The folder a parity run walks and the crush `src` folder whose ports it checks, as `vite.config.ts` provides them on the `parity` project from the caller's environment.
export const parityInput = z.object({
  folder: z.string().min(1, 'parityFolder names no folder to check, so set it in vite.config.ts and run `vp run parity:eslint`').max(2048),
  ports: z.string().min(1).max(2048),
})
