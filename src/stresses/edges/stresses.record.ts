import { functionsOf, judgedSitesOf, mergedOf, verdictBasesOf } from '../../judge/judge.operations.ts'
import { readJustifications } from '../../justify/edges/load.ts'
import { justifiedOf } from '../../justify/justify.operations.ts'
import { siteQuestionsOf } from '../../questions/questions.operations.ts'
import { getJudged } from '../../record/edges/parts.db.ts'
import { getPlan } from '../../record/edges/plan.db.ts'
import { readCurrentRecord, type Record } from '../../record/edges/record.db.ts'
import type { CrushError } from '../../utils/errors.ts'
import { entryAt } from '../../utils/lookup.ts'
import type { Safe } from '../../utils/safe.ts'
import { checksOf, type StressRow, stressesOf } from '../stresses.operations.ts'

const rowsOf = (record: Record): Safe<StressRow[], CrushError> => {
  const { files } = getPlan(record)
  const runs = getJudged(record, { withHits: false })
  const merged = mergedOf(runs.map(({ verdicts }) => verdicts))
  const sites = judgedSitesOf(files, merged)
  const { data: entries, error } = readJustifications(runs)
  if (error) return { data: null, error }

  const justified = new Set<string>()
  if (entries.length) {
    const { all, open } = siteQuestionsOf(sites, new Set(), new Set(), functionsOf(files, runs))
    const sourceHashes = new Map(files.map(({ path, hash }) => [path, hash]))
    const { accepted } = justifiedOf({ entries, questions: all, sourceHashes, bases: verdictBasesOf(runs) })
    const acceptedIds = new Set(accepted.map(({ id }) => id))
    for (const { id, sites: keys } of open) {
      if (acceptedIds.has(id)) for (const key of keys) justified.add(key)
    }
  }

  const checks = checksOf(files)
  const counted = sites.map(({ key, status }) => ({ key, status, check: entryAt(checks, key, 'a planned site'), catcher: merged.get(key)?.catcher ?? null }))
  return { data: stressesOf({ sites: counted, justified }), error: null }
}

export const stressesIn = (path: string): Safe<StressRow[], CrushError> => {
  const { data, error } = readCurrentRecord(path, rowsOf)
  return error ? { data: null, error } : data
}
