// Mirrors the parts of Vitest's runner API and private worker state crush's runner reads: https://vitest.dev/advanced/runner
import type * as Vitest from 'vite-plus/test'
import type { RunnerTestFile } from 'vite-plus/test'
import { z } from 'zod'

// Vitest's own runner class, from the copy the project's tests register with.
export const runnerModuleOutput = z.object({
  TestRunner: z.custom<typeof Vitest.TestRunner>((value) => typeof value === 'function'),
})

// A function of Vitest's browser module that loads test files and registers or runs their tests, kept as Vitest's own function.
export type BrowserFunction = (paths: string[], runner: InstanceType<typeof Vitest.TestRunner>) => Promise<RunnerTestFile[]>

const browserFunction = z.custom<BrowserFunction>((value) => typeof value === 'function')

// The two functions of Vitest's browser module crush calls, neither of which Vitest exports publicly.
export const browserModuleOutput = z.object({
  collectTests: browserFunction,
  startTests: browserFunction,
})

// Vitest's private worker state: the context the project provided, which each pass rewrites.
// It is Vitest's own object, kept as it is, so a rewrite reaches Vitest.
export const workerStateOutput = z.object({
  providedContext: z.custom<object>((value) => typeof value === 'object' && value !== null),
})
