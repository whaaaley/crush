import { asc } from 'drizzle-orm'
import { holds, holdTests } from '../../crush.tables.ts'
import type { Hold } from '../../judge/judge.schema.ts'
import { entryAt } from '../../utils/lookup.ts'
import { siteIdsOf, siteKeysOf } from './plan.db.ts'
import { chunksOf, type Record } from './record.db.ts'

// Every hold in one transaction, replacing the last.
export const setHolds = (db: Record, held: Hold[]): void => {
  db.transaction(
    (tx) => {
      tx.delete(holds).run()
      const siteOf = siteIdsOf(tx)
      const holdRows = held.map(({ key, basis }) => ({ site: entryAt(siteOf, key, 'a held crush'), basisHash: basis }))
      const testRows = held.flatMap(({ key, tests }) => tests.map((testKey) => ({ site: entryAt(siteOf, key, 'a held crush'), testKey })))
      for (const chunk of chunksOf(holdRows)) tx.insert(holds).values(chunk).run()
      for (const chunk of chunksOf(testRows)) tx.insert(holdTests).values(chunk).run()
    },
    { behavior: 'immediate' },
  )
}

// Every hold, in key order as the report wrote them.
export const getHolds = (db: Record): Hold[] => {
  return db.transaction((tx) => {
    const keyOf = siteKeysOf(tx)
    const tests = Map.groupBy(tx.select().from(holdTests).orderBy(asc(holdTests.id)).all(), ({ site }) => site)
    return tx
      .select()
      .from(holds)
      .all()
      .map(({ site, basisHash }) => ({ key: entryAt(keyOf, site, 'a held crush'), basis: basisHash, tests: (tests.get(site) ?? []).map(({ testKey }) => testKey) }))
      .toSorted((left, right) => left.key.localeCompare(right.key))
  })
}
