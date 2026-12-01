import { asc } from 'drizzle-orm'
import { candidateEdits, candidates, mergeBasis } from '../../crush.tables.ts'
import type { Candidate } from '../../judge/judge.schema.ts'
import { entryAt } from '../../utils/lookup.ts'
import { type CrushError, failed } from '../../utils/errors.ts'
import type { Safe } from '../../utils/safe.ts'
import { forcedOf, forcingOf, siteIdsOf, siteKeysOf } from './plan.db.ts'
import { chunksOf, type Reader, type Record } from './record.db.ts'

// The merge's candidates and the basis it chose them under, in one transaction, replacing the last.
export const setCandidates = (db: Record, list: Candidate[], basis: string): void => {
  db.transaction(
    (tx) => {
      tx.delete(candidates).run()
      tx.delete(mergeBasis).run()
      const siteOf = siteIdsOf(tx)
      const candidateRows = list.map(({ key, point, forced, start }, position) => ({ id: position + 1, site: entryAt(siteOf, key, 'a candidate crush'), point, forced: forcedOf(forced), startAt: start }))
      const editRows = list.flatMap(({ edits }, position) => edits.map((edit) => ({ candidate: position + 1, startAt: edit.start, endAt: edit.end })))
      for (const chunk of chunksOf(candidateRows)) tx.insert(candidates).values(chunk).run()
      for (const chunk of chunksOf(editRows)) tx.insert(candidateEdits).values(chunk).run()
      tx.insert(mergeBasis).values({ hash: basis }).run()
    },
    { behavior: 'immediate' },
  )
}
export const getCandidates = (db: Record): Candidate[] => {
  return db.transaction((tx) => {
    const keyOf = siteKeysOf(tx)
    const edits = Map.groupBy(tx.select().from(candidateEdits).orderBy(asc(candidateEdits.id)).all(), ({ candidate }) => candidate)
    return tx
      .select()
      .from(candidates)
      .orderBy(asc(candidates.id))
      .all()
      .map(({ id, site, point, forced, startAt }) => ({
        key: entryAt(keyOf, site, 'a candidate crush'),
        point,
        forced: forcingOf(forced),
        start: startAt,
        edits: (edits.get(id) ?? []).map((edit) => ({ start: edit.startAt, end: edit.endAt })),
      }))
  })
}

// The basis the last merge chose its candidates under.
export const getMergeBasis = (db: Reader): Safe<string, CrushError> => {
  const [row] = db.select().from(mergeBasis).limit(1).all()
  if (!row) return failed('the record holds no merge basis, so judge has not merged its verdicts')
  return { data: row.hash, error: null }
}
