import { asc, eq, inArray } from 'drizzle-orm'
import { testFiles, testRuns, verifiedDrops, verifiedDropTests, verifiedFiles } from '../../crush.tables.ts'
import type { Verified } from '../../judge/judge.schema.ts'
import { entryAt } from '../../utils/lookup.ts'
import { CrushError } from '../../utils/errors.ts'
import { byPath } from '../parts.operations.ts'
import { siteIdsOf, siteKeysOf } from './plan.db.ts'
import { chunksOf, type Record } from './record.db.ts'

// Removes one test file's joint-check part, so a run that could not check it leaves no earlier check standing for it.
export const clearVerified = (db: Record, path: string): void => {
  db.delete(verifiedFiles)
    .where(inArray(verifiedFiles.testFile, db.select({ id: testFiles.id }).from(testFiles).where(eq(testFiles.path, path))))
    .run()
}

// One test file's part of the joint check in one transaction, replacing its last.
export const setVerified = (db: Record, { file, candidates: candidatesHash, dropped }: Verified): CrushError | null => {
  return db.transaction(
    (tx) => {
      const [row] = tx.select({ id: testFiles.id }).from(testFiles).where(eq(testFiles.path, file)).limit(1).all()
      if (!row) return new CrushError(`${file} has no judged part, so the joint check ran before judge saved it`)
      tx.delete(verifiedFiles).where(eq(verifiedFiles.testFile, row.id)).run()
      tx.insert(verifiedFiles).values({ testFile: row.id, candidatesHash }).run()
      const siteOf = siteIdsOf(tx)
      const testOf = new Map(
        tx
          .select({ id: testRuns.id, testKey: testRuns.testKey })
          .from(testRuns)
          .where(eq(testRuns.testFile, row.id))
          .all()
          .map(({ id, testKey }) => [testKey, id]),
      )
      const dropRows = dropped.map(({ key }) => ({ testFile: row.id, site: entryAt(siteOf, key, 'a dropped crush') }))
      // A file drops each crush once, so its drop's row is found by its site.
      const insertDrops = (chunk: typeof dropRows): { id: number; site: number }[] => tx.insert(verifiedDrops).values(chunk).returning({ id: verifiedDrops.id, site: verifiedDrops.site }).all()
      const inserted = chunksOf(dropRows).flatMap(insertDrops)
      const dropOf = new Map(inserted.map(({ id, site }) => [site, id]))
      const testRows = dropped.flatMap(({ key, tests }) => {
        const drop = entryAt(dropOf, entryAt(siteOf, key, 'a dropped crush'), 'a dropped crush')
        return tests.map((test) => ({ dropped: drop, test: entryAt(testOf, test, 'a test that failed with a dropped crush') }))
      })
      for (const chunk of chunksOf(testRows)) tx.insert(verifiedDropTests).values(chunk).run()
      return null
    },
    { behavior: 'immediate' },
  )
}

// The candidate set one test file's joint check ran last, by its hash, or null when it has checked none.
export const getCheckedCandidatesNullable = (db: Record, path: string): string | null => {
  const [row] = db.select({ candidates: verifiedFiles.candidatesHash }).from(verifiedFiles).innerJoin(testFiles, eq(verifiedFiles.testFile, testFiles.id)).where(eq(testFiles.path, path)).limit(1).all()
  return row ? row.candidates : null
}

// Every test file's part of the joint check, in path order.
export const getVerified = (db: Record): Verified[] => {
  return db.transaction((tx) => {
    const keyOf = siteKeysOf(tx)
    const testKeyOf = new Map(
      tx
        .select({ id: testRuns.id, testKey: testRuns.testKey })
        .from(testRuns)
        .all()
        .map(({ id, testKey }) => [id, testKey]),
    )
    const tests = Map.groupBy(tx.select().from(verifiedDropTests).orderBy(asc(verifiedDropTests.id)).all(), ({ dropped }) => dropped)
    const drops = Map.groupBy(tx.select().from(verifiedDrops).orderBy(asc(verifiedDrops.id)).all(), ({ testFile }) => testFile)
    const parts = tx
      .select({ testFile: verifiedFiles.testFile, path: testFiles.path, candidatesHash: verifiedFiles.candidatesHash })
      .from(verifiedFiles)
      .innerJoin(testFiles, eq(verifiedFiles.testFile, testFiles.id))
      .all()
      .map(({ testFile, path, candidatesHash }) => ({
        file: path,
        candidates: candidatesHash,
        dropped: (drops.get(testFile) ?? []).map(({ id, site }) => ({ key: entryAt(keyOf, site, 'a dropped crush'), tests: (tests.get(id) ?? []).map(({ test }) => entryAt(testKeyOf, test, 'a test that failed with a dropped crush')) })),
      }))
    return byPath(parts)
  })
}
