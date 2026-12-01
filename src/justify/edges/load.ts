import type { RunnerTestFile, RunnerTestSuite } from 'vite-plus/test'
import { failed } from '../../utils/errors.ts'
import type { Safe } from '../../utils/safe.ts'
import { duplicateOf } from '../justify.operations.ts'
import { justificationList, type LocatedJustification } from '../justify.schema.ts'

export const suiteJustificationsOf = (file: string, tree: RunnerTestFile, isLiteral: (entries: object) => boolean): Safe<LocatedJustification[]> => {
  const entries: LocatedJustification[] = []
  const visit = (suite: RunnerTestSuite, path: string, ancestry: number[]): Error | null => {
    const separator = suite === tree ? '::' : ' > '
    for (const [suiteIndex, task] of suite.tasks.entries()) {
      if (task.type !== 'suite') continue
      const title = `${path}${separator}${task.name}`
      const suitePosition = [...ancestry, suiteIndex]
      const declared = task.meta.justifies
      if (declared !== undefined && declared !== suite.meta.justifies) {
        const parsed = justificationList.safeParse(declared)
        if (!parsed.success) return failed(`${title} meta.justifies must list { id, basis, reason }: ${parsed.error.message}`).error
        if (!isLiteral(declared)) return failed(`${title} must declare meta.justifies as an inline literal array`).error
        for (const [index, entry] of parsed.data.entries()) {
          const position = JSON.stringify([file, suitePosition, index])
          entries.push({ ...entry, path: title, position })
        }
      }

      const error = visit(task, title, suitePosition)
      if (error) return error
    }

    return null
  }

  const error = visit(tree, file, [])
  return error ? { data: null, error } : { data: entries, error: null }
}

export const readJustifications = (runs: { justifications?: LocatedJustification[] }[]): Safe<LocatedJustification[]> => {
  const entries = runs.flatMap(({ justifications }) => justifications ?? [])
  const duplicate = duplicateOf(entries)
  if (duplicate) return failed(`${duplicate.paths[0]} and ${duplicate.paths[1]} both justify ${duplicate.id}; keep one entry`)
  return { data: entries, error: null }
}
