export type PlanSpeed = { plan: number; cachedPlan: number; built: number; cached: number; writes: number }
export type BaselineSpeed = { started: number; ended: number; writes: number }
export type PassSpeed = { ms: number; reruns: number; sites: number }
export type JudgeSpeed = { judge: PassSpeed; merge: number; verify: { ms: number; reruns: number }; writes: number; reused: number }

export const planSpeedKey = 'crushPlanSpeed'

export const judgeSpeedOf = (): JudgeSpeed => ({
  judge: { ms: 0, reruns: 0, sites: 0 },
  merge: 0,
  verify: { ms: 0, reruns: 0 },
  writes: 0,
  reused: 0,
})

// The shards' figures as one command's: their counts added, and each pass timed by the shard that took longest, since the shards run it side by side.
export const judgeSpeedsOf = (speeds: readonly JudgeSpeed[]): JudgeSpeed => {
  const total = judgeSpeedOf()
  for (const { judge, merge, verify, writes, reused } of speeds) {
    total.judge.ms = Math.max(total.judge.ms, judge.ms)
    total.judge.reruns += judge.reruns
    total.judge.sites += judge.sites
    total.merge = Math.max(total.merge, merge)
    total.verify.ms = Math.max(total.verify.ms, verify.ms)
    total.verify.reruns += verify.reruns
    total.writes += writes
    total.reused += reused
  }

  return total
}

export const now = (): number => performance.timeOrigin + performance.now()

// Parallel files' baseline intervals count once in wall time.
export const baselineMsOf = (files: BaselineSpeed[]): number => {
  let time = 0
  let through = 0
  for (const { started, ended } of files.toSorted((a, b) => a.started - b.started)) {
    time += Math.max(0, ended - Math.max(through, started))
    through = Math.max(through, ended)
  }
  return time
}
