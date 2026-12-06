import 'vite-plus/test'
import type { Justification } from '../justify/justify.schema.ts'
import type { ExploreTarget } from '../explore/edges/explore.ts'
import {
  exploreLimitsProvideKey,
  explorePathsProvideKey,
  exploreSeedProvideKey,
  judgeRedundantProvideKey,
  judgeFilesProvideKey,
  judgeRelatedProvideKey,
  questionsRelatedProvideKey,
  judgeShardsProvideKey,
  phaseProvideKey,
  recordTestFilesProvideKey,
  removableTestsProvideKey,
  rootProvideKey,
  rulesProvideKey,
  stepsProvideKey,
  vitestProvideKey,
} from './edges/vitest.ts'
import type { RemovableTests } from './judge.schema.ts'
import { type BaselineSpeed, type JudgeSpeed, type PlanSpeed, planSpeedKey } from './edges/speed.ts'

// The runner reads each off a test's options, so a test names the question it answers, why it stays though nothing needs it, and the steps it takes with why a heavy one needs them.
// A consumer with its own vite-plus install extends its own TaskMeta with these, since this file's augmentation reaches only crush's install.
export type CrushTaskMeta = {
  answers?: string | string[]
  justifies?: Justification[]
  keeps?: string
  steps?: number
  stepsReason?: string
  // A test names the export of its own file that explore's capture explores as a property, with its two sides for a two-run one.
  explores?: string
  twin?: { first: string; second: string; related: string }
}

declare module 'vite-plus/test' {
  interface TestContext {
    crushExploreProperties?: ExploreTarget[]
  }
  interface TaskMeta extends CrushTaskMeta {
    crushBaselineSpeed?: BaselineSpeed
    crushJudgeSpeed?: JudgeSpeed
    crushOpen?: number
    crushOpenIn?: string
  }

  // The runner injects the command project settings, including the selected files for judge and the seed and paths for explore.
  interface ProvidedContext {
    [vitestProvideKey]: string
    [phaseProvideKey]: 'record' | 'judge' | 'verify' | 'property'
    [rulesProvideKey]: string
    [rootProvideKey]: string
    [removableTestsProvideKey]: RemovableTests
    [stepsProvideKey]: boolean
    [recordTestFilesProvideKey]: string[]
    [explorePathsProvideKey]: string[] | null
    [exploreSeedProvideKey]: number
    [exploreLimitsProvideKey]: { maxTotalTime: number; runs: number }
    [judgeFilesProvideKey]: string[]
    [judgeShardsProvideKey]: number
    [judgeRelatedProvideKey]: string[]
    [questionsRelatedProvideKey]: string[]
    [judgeRedundantProvideKey]: boolean
    [planSpeedKey]: PlanSpeed
  }
}
