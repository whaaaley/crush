import 'vite-plus/test'
import type { z } from 'zod'
import { parityProvideKey, strykerParityProvideKey } from './edges/vitest.ts'
import type { parityInput } from './parity.schema.ts'
import type { strykerParityInput } from './stryker/stryker.schema.ts'

declare module 'vite-plus/test' {
  // Each parity run injects the settings `vite.config.ts` provides on its project.
  interface ProvidedContext {
    [parityProvideKey]: z.input<typeof parityInput>
    [strykerParityProvideKey]: z.input<typeof strykerParityInput>
  }
}
