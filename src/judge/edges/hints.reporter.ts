import { relative } from 'node:path'
import type { Reporter, TestModule, TestRunEndReason, Vitest } from 'vite-plus/test/node'
import { hintLinesOf } from '../hints.ts'

type HintCommand = 'record' | 'judge' | 'questions' | 'explore'

const commands: ReadonlySet<string> = new Set(['record', 'judge', 'questions', 'explore'])

const isHintCommand = (name: string): name is HintCommand => commands.has(name)

type RunHintsInput = {
  ctx: Vitest
  modules: ReadonlyArray<TestModule>
  reason: TestRunEndReason
}

// The hint lines for the crush command this run is, or none for a run of another project.
export const runHintsOf = ({ ctx, modules, reason }: RunHintsInput): string[] => {
  const project = ctx.projects.find(({ name }) => isHintCommand(name))
  if (!project || !isHintCommand(project.name)) return []
  // A judge run adds crush's own runner files to the related list, and those sit outside the project, so only the paths inside it are the user's.
  const related = (ctx.config.related ?? []).map((path) => relative(ctx.config.root, path)).filter((path) => !path.startsWith('..'))
  const metas = modules.flatMap((module) => [...module.children.allTests()].map((test) => test.meta()))
  const open = metas.reduce((total, { crushOpen }) => total + (crushOpen ?? 0), 0)
  const [firstFile = null] = metas.flatMap(({ crushOpenIn }) => (crushOpenIn ? [crushOpenIn] : []))

  return hintLinesOf({ command: project.name, isPassed: reason === 'passed', related, open, firstFile })
}

// Ends a questions or explore run with the hint, skill and next-step lines, after Vitest's own report.
export default class HintsReporter implements Reporter {
  ctx: Vitest | undefined

  onInit(ctx: Vitest): void {
    this.ctx = ctx
  }

  onTestRunEnd(modules: ReadonlyArray<TestModule>, _errors: unknown, reason: TestRunEndReason): void {
    if (!this.ctx) return
    for (const line of runHintsOf({ ctx: this.ctx, modules, reason })) this.ctx.logger.log(line)
  }
}
