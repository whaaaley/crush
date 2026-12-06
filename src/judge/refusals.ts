// Each refusal ends with the command that clears it, so an agent reading only the error knows its next step.

type UnreadableInput = {
  path: string
  message: string
}

export const unreadableRecordOf = ({ path, message }: UnreadableInput): string => `the record at ${path} could not be read: ${message}; delete it and run \`vp run record\` to rebuild it`

export const stillWorkingOf = (files: readonly string[], ms: number): string => `test files still working after ${ms} ms: ${files.join(', ')}; let the run holding them finish, or run \`vp run record\` if it stopped`

export const refusedJudge = 'the judge phase was refused, so this run has no parts to report; run `vp run judge` again'

export const stalePlanOf = (paths: readonly string[]): string => `crush's plan is stale for ${paths.join(', ')}; run \`vp run judge\` again`

export const changedDuringRunOf = (paths: readonly string[]): string => `crush's plan is stale, since these sources changed during the run: ${paths.join(', ')}. Their sites stay unjudged until \`vp run judge\` runs again.`

export const failedJudgingOf = (count: number): string => `${count} test files failed during judging; make them pass, then run \`vp run judge\` again`

export const missingVitestOf = (root: string): string => `crush found no vite-plus/test from ${root}; install it with \`vp add -D vite-plus\``

export const stalePluginOf = (name: string, named: string): string => `the record was made from other sources than these, so ${name} stops; run \`vp run record:related ${named}\` first`

export const markedPluginOf = (name: string, markers: number): string => `a record still holds ${markers} ${markers === 1 ? 'marker' : 'markers'}, so ${name} stops; let it finish, or run \`vp run record\` if it stopped`
