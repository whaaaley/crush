import { z } from 'zod'
import { MinimalReporter, type TestModule, type TestRunEndReason, type Vitest } from 'vite-plus/test/node'
import { runHintsOf } from './hints.reporter.ts'
import { baselineMsOf, judgeSpeedsOf, type PassSpeed, planSpeedKey } from './speed.ts'

const seconds = (ms: number): string => `${(ms / 1000).toFixed(3)} s`
const passLine = ({ ms, reruns, sites }: PassSpeed): string => `${seconds(ms)}, ${reruns} reruns, ${sites ? (reruns / sites).toFixed(2) : '0.00'} reruns/site`

// The reporter's options, as `['crush/reporter', { timings: true }]` passes them: the timing line, crush's own speed readout, prints only when asked for.
const optionsInput = z.object({ timings: z.boolean().default(false) })

// Preserve Vitest's final diagnostics without printing a banner, progress or per-file results.
export default class CompletionReporter extends MinimalReporter {
  readonly isTimed: boolean

  constructor(options: unknown = {}) {
    super()
    this.isTimed = optionsInput.parse(options).timings
  }

  override onInit(ctx: Vitest): void {
    this.ctx = ctx
    this.silent = true
  }

  override onTestModuleEnd(): void {}

  override onTestRunEnd(modules: ReadonlyArray<TestModule>, errors: Parameters<MinimalReporter['onTestRunEnd']>[1], reason: TestRunEndReason): void {
    super.onTestRunEnd(modules, errors, reason)

    const project = this.ctx.projects.find(({ name }) => name === 'record' || name === 'judge')
    if (!project) return
    if (this.isTimed) this.log(this.timingLineOf(project, modules, reason))
    for (const line of runHintsOf({ ctx: this.ctx, modules, reason })) this.log(line)
  }

  // The phase's status, wall time and where its time went, a speed readout for working on crush itself.
  private timingLineOf(project: Vitest['projects'][number], modules: ReadonlyArray<TestModule>, reason: TestRunEndReason): string {
    const plan = project.getProvidedContext()[planSpeedKey]
    const files = modules.flatMap((module) => module.meta().crushBaselineSpeed ?? [])
    const judge = judgeSpeedsOf(modules.flatMap((module) => module.meta().crushJudgeSpeed ?? []))
    const parts = [
      `${project.name} ${reason === 'passed' ? 'done' : 'failed'}`,
      `wall ${seconds(performance.now())}`,
      `plan ${seconds(plan?.plan ?? 0)}, ${plan?.built ?? 0} built`,
      `cached plan ${seconds(plan?.cachedPlan ?? 0)}, ${plan?.cached ?? 0} reused`,
    ]
    if (project.name === 'record') parts.push(`baseline ${seconds(baselineMsOf(files))}`)
    else {
      parts.push(`judge ${passLine(judge.judge)}`, `merge ${seconds(judge.merge)}`, `verify ${seconds(judge.verify.ms)}, ${judge.verify.reruns} reruns`)
    }

    const writes = (plan?.writes ?? 0) + judge.writes + files.reduce((total, file) => total + file.writes, 0)
    parts.push(`record.db writes ${seconds(writes)}`, `verdicts reused ${judge.reused}, judged ${judge.judge.sites}`)
    return parts.join(' | ')
  }
}
