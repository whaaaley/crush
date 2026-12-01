import { z } from 'zod'

const maximumSeconds = Math.floor(Number.MAX_SAFE_INTEGER / 1000)
export const exploreLimitsInput = z.strictObject({ maxTotalTime: z.int().min(0).max(maximumSeconds).default(0), runs: z.int().min(-1).default(-1) })
export type ExploreLimits = z.input<typeof exploreLimitsInput>

type ExploreBudget = { remainingMs: () => number; isLeft: () => boolean; used: () => number; takeRun: () => boolean }

export const exploreBudgetOf = ({ maxTotalTime, runs }: z.output<typeof exploreLimitsInput>, now: () => number): ExploreBudget => {
  const deadline = maxTotalTime === 0 ? Infinity : now() + maxTotalTime * 1000
  let used = 0
  const remainingMs = (): number => Math.max(0, deadline - now())
  const isLeft = (): boolean => (runs < 0 || used < runs) && remainingMs() > 0
  return {
    remainingMs,
    isLeft,
    used: (): number => used,
    takeRun: (): boolean => {
      if (!isLeft()) return false
      used++
      return true
    },
  }
}
