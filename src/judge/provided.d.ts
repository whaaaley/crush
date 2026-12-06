import 'vite-plus/test'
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
import type { CrushTaskMeta } from './task-meta.ts'

// JSR refuses a published module that extends another package's types, so this lives in a declaration file no export imports.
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
