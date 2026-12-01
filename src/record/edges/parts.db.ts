import { z } from 'zod'
import { and, asc, desc, eq, inArray, isNull, notInArray, sql, sum } from 'drizzle-orm'
import type { ExportCallInput } from '../../capture/capture.schema.ts'
import { entries, hits, judgedState, partAssignees, readSequences, sidePasses, sites, testFileChanged, testFileOutside, testFileProperties, testFileReads, testFiles, testRuns, verdicts, verifiedFiles } from '../../crush.tables.ts'
import type { Judged } from '../../judge/judge.schema.ts'
import { byPath, hitTextOf, partFrom, partTextOf } from '../parts.operations.ts'
import { entryAt, itemAt } from '../../utils/lookup.ts'
import { prepareExportCalls, writeExportCalls } from './calls.db.ts'
import { siteIdsFor, siteKeysOf } from './plan.db.ts'

import { chunksOf, type Reader, type Record } from './record.db.ts'

const answersInput = z.array(z.string())

// A test's answers are kept as one JSON list, null for a test that answers nothing.
const storedAnswersOf = (answers: readonly string[]): string | null => (answers.length ? JSON.stringify(answers) : null)

// Every read sequence the record holds for one test file, by generation, its units in the order first entered.
export const getReadSequences = (db: Reader, path: string): Map<number, string[]> => {
  const rows = db.select().from(readSequences).where(eq(readSequences.testFile, path)).orderBy(asc(readSequences.generation), asc(readSequences.position)).all()
  return new Map([...Map.groupBy(rows, ({ generation }) => generation)].map(([generation, each]) => [generation, each.map(({ unit }) => unit)]))
}

// The generation a test file's next run reads under, past every one the record holds for it.
export const getNextGeneration = (db: Record, path: string): number => {
  const [row] = db
    .select({ generation: sql<number | null>`max(${readSequences.generation})` })
    .from(readSequences)
    .where(eq(readSequences.testFile, path))
    .all()
  return (row?.generation ?? 0) + 1
}

// One test file's read sequence of a generation from a position on, its units in the order first entered, rows already saved kept.
const setSequence = (tx: Pick<Record, 'insert'>, path: string, { generation, units }: Judged['sequence'], from: number): void => {
  const rows = units.slice(from).map((unit, at) => ({ testFile: path, generation, position: from + at, unit }))
  for (const chunk of chunksOf(rows)) tx.insert(readSequences).values(chunk).onConflictDoNothing().run()
}

// The fork sides the tests passed through most often, the hottest first, naming the same sides on every record of the same tests.
export const getHottestSides = (db: Record, limit: number): { siteKey: string; side: string; passes: number }[] => {
  const passes = sql<number>`cast(${sum(sidePasses.passes)} as integer)`
  return db
    .select({ siteKey: sites.siteKey, side: sidePasses.side, passes })
    .from(sidePasses)
    .innerJoin(sites, eq(sidePasses.site, sites.id))
    .groupBy(sites.siteKey, sidePasses.side)
    .orderBy(desc(passes), asc(sites.siteKey), asc(sidePasses.side))
    .limit(limit)
    .all()
}

export const getSlowestTests = (db: Record, limit: number): { testKey: string; ns: number }[] => db.select({ testKey: testRuns.testKey, ns: testRuns.ns }).from(testRuns).orderBy(desc(testRuns.ns), asc(testRuns.testKey)).limit(limit).all()

// The part a test file's last run left, its tests named by key rather than row, as `partFrom` names them.
// Its verdicts are left out, since a judge rewrites them on a part whose every other row stands.
const partOf = (db: Reader, testFile: number): string => {
  const runs = db.select().from(testRuns).where(eq(testRuns.testFile, testFile)).all()
  const keyOf = new Map(runs.map(({ id, testKey }) => [id, testKey]))
  return partTextOf({
    runs: runs.map(({ id: _id, testFile: _testFile, ns: _ns, ...run }) => run),
    taken: db
      .select({ site: hits.site, side: hits.side, test: hits.test })
      .from(hits)
      .innerJoin(testRuns, eq(hits.test, testRuns.id))
      .where(eq(testRuns.testFile, testFile))
      .all()
      .map(({ site, side, test }) => hitTextOf(site, side, keyOf.get(test))),
    entered: db
      .select({ unit: entries.unit, test: entries.test })
      .from(entries)
      .innerJoin(testRuns, eq(entries.test, testRuns.id))
      .where(eq(testRuns.testFile, testFile))
      .all()
      .map(({ unit, test }) => ({ unit, testKey: keyOf.get(test) })),
    passes: db.select({ site: sidePasses.site, side: sidePasses.side, passes: sidePasses.passes }).from(sidePasses).where(eq(sidePasses.testFile, testFile)).all(),
    reads: db.select({ path: testFileReads.path, hash: testFileReads.hash }).from(testFileReads).where(eq(testFileReads.testFile, testFile)).all(),
    outside: db.select({ path: testFileOutside.path }).from(testFileOutside).where(eq(testFileOutside.testFile, testFile)).all(),
    changed: db.select({ path: testFileChanged.path }).from(testFileChanged).where(eq(testFileChanged.testFile, testFile)).all(),
    properties: db.select({ name: testFileProperties.name }).from(testFileProperties).where(eq(testFileProperties.testFile, testFile)).all(),
  })
}

// A hit or verdict for a site a plan written since has dropped, or a hit by a test this file did not run, is left out, since neither stands.
// The file's read sequence of this run is saved, and every generation its verdicts no longer read goes.
export type CapturedPart = { calls: ExportCallInput[]; clearVerification: boolean; clearFailure?: boolean }

export const setJudged = (
  db: Record,
  { file, hash, reused, tests, justifications, failure, properties, hits: taken, entered, verdicts: judged, reads, rerunFailing, passes, outside, changed, assignees, sequence }: Judged,
  captured?: CapturedPart,
): void => {
  const calls = captured && prepareExportCalls(captured.calls)
  const isRerunFailing = new Set(rerunFailing)
  const runs = tests.map(({ key, name, passed, isSteady, answers, ...test }) => ({
    testKey: key,
    name: name ?? null,
    passed: passed ? 1 : 0,
    isSteady: isSteady ? 1 : 0,
    rerunFailed: isRerunFailing.has(key) ? 1 : 0,
    answers: storedAnswersOf(answers),
    ...test,
  }))
  const siteKeys = new Set(judged.map(({ key }) => key))
  for (const { siteKey } of taken) siteKeys.add(siteKey)
  for (const { siteKey } of passes) siteKeys.add(siteKey)
  if (calls) for (const { steps } of calls) for (const { siteKey } of steps) siteKeys.add(siteKey)

  db.transaction(
    (tx) => {
      const [before] = tx.select({ hash: testFiles.hash }).from(testFiles).where(eq(testFiles.path, file)).limit(1).all()
      const part = { hash, reused, justifications: justifications?.length ? justifications : null }
      // A failure an earlier phase of this record stored stands, so a later phase's rewrite adds to it and never clears it.
      const updated = { ...part, failure: captured?.clearFailure ? failure : sql`coalesce(${testFiles.failure}, excluded.failure)` }
      const upserted = tx
        .insert(testFiles)
        .values({ path: file, ...part, failure })
        .onConflictDoUpdate({ target: testFiles.path, set: updated })
        .returning({ id: testFiles.id })
        .all()
      const { id: testFile } = itemAt(upserted, 0)
      // A part written since the last clean judge leaves its state behind, so the next judge judges again.
      tx.delete(judgedState).run()
      if (captured?.clearVerification) tx.delete(verifiedFiles).where(eq(verifiedFiles.testFile, testFile)).run()
      const siteOf = siteIdsFor(tx, [...siteKeys])
      // The assignment the part was judged under replaces the one before, even where the rest of the part is left as it was.
      tx.delete(partAssignees).where(eq(partAssignees.testFile, testFile)).run()
      for (const chunk of chunksOf(assignees.map(({ source, assignee }) => ({ testFile, source, assignee })))) tx.insert(partAssignees).values(chunk).run()
      // A rerun of an unchanged test file that left every row of its part as it was rewrites only its tests' timings, since rewriting a file's every hit is most of a warm record's writes.
      const testRows = tests.map(({ key, answers, ...test }) => ({ testFile, testKey: key, ...test, answers: storedAnswersOf(answers), rerunFailed: isRerunFailing.has(key) }))
      // A part's verdicts are written apart from its other rows, so a judge adding verdicts to the part a record just wrote rewrites only those.
      const writeVerdicts = (testOf: ReadonlyMap<string, number>): void => {
        const verdictRows = judged.flatMap(({ key, status, catcher, backup, reruns, basis, readHash, reads: at, isReused, deferred }) => {
          const site = siteOf.get(key)
          const caught = { catcher: catcher ? entryAt(testOf, catcher, 'a catching test') : null, backup: backup ? entryAt(testOf, backup, 'a backup test') : null }
          return site ? [{ testFile, site, status, ...caught, reruns, basisHash: basis, readHash: readHash ?? null, readGeneration: at.generation, readCount: at.count, isReused, deferredTo: deferred }] : []
        })
        for (const chunk of chunksOf(verdictRows)) tx.insert(verdicts).values(chunk).run()
        setSequence(tx, file, sequence, 0)
        const kept = [...new Set([sequence.generation, ...judged.map(({ reads: at }) => at.generation)])]
        tx.delete(readSequences)
          .where(and(eq(readSequences.testFile, file), notInArray(readSequences.generation, kept)))
          .run()
      }
      if (before?.hash === hash && partOf(tx, testFile) === partFrom({ runs, taken, entered, reads, passes, outside, changed, properties, siteOf })) {
        // Every test key is already this file's, so the upsert only moves each test's timing.
        for (const chunk of chunksOf(testRows)) {
          tx.insert(testRuns)
            .values(chunk)
            .onConflictDoUpdate({ target: testRuns.testKey, set: { ns: sql`excluded.ns` } })
            .run()
        }

        tx.delete(verdicts).where(eq(verdicts.testFile, testFile)).run()
        const held = tx.select({ id: testRuns.id, testKey: testRuns.testKey }).from(testRuns).where(eq(testRuns.testFile, testFile)).all()
        writeVerdicts(new Map(held.map(({ id, testKey }) => [testKey, id])))
        if (calls) writeExportCalls(tx, testFile, calls, siteOf)
        return
      }

      tx.delete(verdicts).where(eq(verdicts.testFile, testFile)).run()
      tx.delete(testRuns).where(eq(testRuns.testFile, testFile)).run()
      tx.delete(sidePasses).where(eq(sidePasses.testFile, testFile)).run()
      tx.delete(testFileOutside).where(eq(testFileOutside.testFile, testFile)).run()
      for (const chunk of chunksOf(outside.map((path) => ({ testFile, path })))) tx.insert(testFileOutside).values(chunk).run()
      tx.delete(testFileProperties).where(eq(testFileProperties.testFile, testFile)).run()
      // Two tests may declare one property, which the file holds once.
      for (const chunk of chunksOf([...new Set(properties)].map((name) => ({ testFile, name })))) tx.insert(testFileProperties).values(chunk).run()
      tx.delete(testFileChanged).where(eq(testFileChanged.testFile, testFile)).run()
      for (const chunk of chunksOf(changed.map((path) => ({ testFile, path })))) tx.insert(testFileChanged).values(chunk).run()
      tx.delete(testFileReads).where(eq(testFileReads.testFile, testFile)).run()
      for (const chunk of chunksOf(reads.map(({ path, hash: readHash }) => ({ testFile, path, hash: readHash })))) tx.insert(testFileReads).values(chunk).run()
      const insertTests = (chunk: typeof testRows): { id: number; testKey: string }[] => tx.insert(testRuns).values(chunk).returning({ id: testRuns.id, testKey: testRuns.testKey }).all()
      const inserted = chunksOf(testRows).flatMap(insertTests)
      const testOf = new Map(inserted.map(({ id, testKey }) => [testKey, id]))
      const hitRows = taken.flatMap(({ siteKey, side, testKey }) => {
        const site = siteOf.get(siteKey)
        const test = testOf.get(testKey)
        return site && test ? [{ site, side, test }] : []
      })
      for (const chunk of chunksOf(hitRows)) tx.insert(hits).values(chunk).run()
      const entryRows = entered.flatMap(({ unit, testKey }) => {
        const test = testOf.get(testKey)
        return test ? [{ test, unit }] : []
      })
      for (const chunk of chunksOf(entryRows)) tx.insert(entries).values(chunk).run()
      const passRows = passes.flatMap(({ siteKey, side, passes: count }) => {
        const site = siteOf.get(siteKey)
        return site ? [{ testFile, site, side, passes: count }] : []
      })
      for (const chunk of chunksOf(passRows)) tx.insert(sidePasses).values(chunk).run()
      writeVerdicts(testOf)
      if (calls) writeExportCalls(tx, testFile, calls, siteOf)
    },
    { behavior: 'immediate' },
  )
}

// Removes one test file's judged part, with its joint-check part, so a run that could not judge it leaves no earlier verdicts standing for it.
export const clearJudged = (db: Record, path: string): void => {
  db.delete(judgedState).run()
  db.delete(testFiles).where(eq(testFiles.path, path)).run()
  db.delete(readSequences).where(eq(readSequences.testFile, path)).run()
}

// Clears a test file's failure as a record's judging reruns it, so only what this record finds of it stands, and a file no phase reruns keeps the last.
export const clearFileFailure = (db: Record, path: string, ranTests: boolean): void => {
  if (!ranTests) return
  db.update(testFiles).set({ failure: null }).where(eq(testFiles.path, path)).run()
}

// Notes why a test file failed outside its tests in a phase after its part was written, as a verify rerun's suite hook, keeping the first reason its part already holds.
export const setFileFailure = (db: Record, path: string, failure: string): void => {
  db.update(testFiles)
    .set({ failure })
    .where(and(eq(testFiles.path, path), isNull(testFiles.failure)))
    .run()
}

const getPartPaths = (db: Pick<Record, 'select' | 'selectDistinct'>): string[] => {
  const judged = db.select({ path: testFiles.path }).from(testFiles).all()
  const reads = db.selectDistinct({ path: readSequences.testFile }).from(readSequences).all()
  return [...new Set([...judged, ...reads].map(({ path }) => path))]
}

export const clearTestFiles = (db: Record, isMissing: (path: string) => boolean): void => {
  db.transaction(
    (tx) => {
      // Hold the write lock from checking each path through deleting its parts and checkpoints.
      const missing = getPartPaths(tx).filter(isMissing)
      for (const rows of chunksOf(missing.map((path) => ({ path })))) {
        const gone = rows.map(({ path }) => path)
        tx.delete(testFiles).where(inArray(testFiles.path, gone)).run()
        tx.delete(readSequences).where(inArray(readSequences.testFile, gone)).run()
      }
    },
    { behavior: 'immediate' },
  )
}

// Whether a test file's every verdict was reused, or null when it has no part, as the joint pass asks of one file.
export const getPartIsAllReusedNullable = (db: Record, path: string): boolean | null => {
  const [row] = db
    .select({ judged: sql<number>`coalesce(sum(${verdicts.isReused} = 0), 0)` })
    .from(testFiles)
    .leftJoin(verdicts, eq(verdicts.testFile, testFiles.id))
    .where(eq(testFiles.path, path))
    .groupBy(testFiles.id)
    .all()
  if (!row) return null
  return row.judged === 0
}

// The parts one read returns: every test file's, or one file's alone, so a file working on its own part reads none of the others.
type PartsInput = { withHits: boolean; path: string | null }

const partsIn = (db: Record, { withHits, path: only }: PartsInput): Judged[] => {
  return db.transaction((tx) => {
    const [chosen] = only === null ? [] : tx.select({ id: testFiles.id }).from(testFiles).where(eq(testFiles.path, only)).limit(1).all()
    if (only !== null && !chosen) return []
    const fileId = chosen?.id ?? null
    const runs = tx
      .select()
      .from(testRuns)
      .where(fileId === null ? undefined : eq(testRuns.testFile, fileId))
      .orderBy(asc(testRuns.id))
      .all()
    const testKeyOf = new Map(runs.map(({ id, testKey }) => [id, testKey]))
    const fileOfTest = new Map(runs.map(({ id, testFile }) => [id, testFile]))
    const tests = Map.groupBy(runs, ({ testFile }) => testFile)
    const judged = Map.groupBy(
      tx
        .select()
        .from(verdicts)
        .where(fileId === null ? undefined : eq(verdicts.testFile, fileId))
        .orderBy(sql`rowid`)
        .all(),
      ({ testFile }) => testFile,
    )
    const counted = Map.groupBy(
      tx
        .select()
        .from(sidePasses)
        .where(fileId === null ? undefined : eq(sidePasses.testFile, fileId))
        .orderBy(asc(sidePasses.site), asc(sidePasses.side))
        .all(),
      ({ testFile }) => testFile,
    )
    // One part without hits only needs the sites its verdicts and pass counts name.
    const needed = fileId === null || withHits ? undefined : new Set([...(judged.get(fileId) ?? []), ...(counted.get(fileId) ?? [])].map(({ site }) => site))
    const keyOf = siteKeysOf(tx, needed)
    const loadedOutside = Map.groupBy(
      tx
        .select()
        .from(testFileOutside)
        .where(fileId === null ? undefined : eq(testFileOutside.testFile, fileId))
        .orderBy(asc(testFileOutside.path))
        .all(),
      ({ testFile }) => testFile,
    )
    const declared = Map.groupBy(
      tx
        .select()
        .from(testFileProperties)
        .where(fileId === null ? undefined : eq(testFileProperties.testFile, fileId))
        .orderBy(asc(testFileProperties.name))
        .all(),
      ({ testFile }) => testFile,
    )
    const changedDuring = Map.groupBy(
      tx
        .select()
        .from(testFileChanged)
        .where(fileId === null ? undefined : eq(testFileChanged.testFile, fileId))
        .orderBy(asc(testFileChanged.path))
        .all(),
      ({ testFile }) => testFile,
    )
    const read = Map.groupBy(
      tx
        .select()
        .from(testFileReads)
        .where(fileId === null ? undefined : eq(testFileReads.testFile, fileId))
        .orderBy(asc(testFileReads.path))
        .all(),
      ({ testFile }) => testFile,
    )
    const enteredBy = Map.groupBy(
      tx
        .select()
        .from(entries)
        .where(fileId === null ? undefined : inArray(entries.test, tx.select({ id: testRuns.id }).from(testRuns).where(eq(testRuns.testFile, fileId))))
        .orderBy(asc(entries.test), asc(entries.unit))
        .all(),
      ({ test }) => entryAt(fileOfTest, test, 'an entering test'),
    )
    const taken = withHits
      ? Map.groupBy(
          tx
            .select()
            .from(hits)
            .orderBy(sql`rowid`)
            .all(),
          ({ test }) => entryAt(fileOfTest, test, 'a hit test'),
        )
      : new Map<number, (typeof hits.$inferSelect)[]>()
    const sequences = Map.groupBy(
      tx
        .select()
        .from(readSequences)
        .where(only === null ? undefined : eq(readSequences.testFile, only))
        .orderBy(asc(readSequences.generation), asc(readSequences.position))
        .all(),
      ({ testFile }) => testFile,
    )
    // A file's latest read sequence, the one its last run's new verdicts read.
    const sequenceOf = (path: string): Judged['sequence'] => {
      const rows = sequences.get(path) ?? []
      const generation = Math.max(0, ...rows.map((row) => row.generation))
      return { generation, units: rows.filter((row) => row.generation === generation).map(({ unit }) => unit) }
    }
    const judgedUnder = Map.groupBy(
      tx
        .select()
        .from(partAssignees)
        .where(fileId === null ? undefined : eq(partAssignees.testFile, fileId))
        .orderBy(asc(partAssignees.source))
        .all(),
      ({ testFile }) => testFile,
    )
    const parts = tx
      .select()
      .from(testFiles)
      .where(fileId === null ? undefined : eq(testFiles.id, fileId))
      .all()
      .map(({ id, path, hash, reused, justifications, failure }) => ({
        justifications: justifications ?? undefined,
        file: path,
        hash,
        failure,
        tests: (tests.get(id) ?? []).map(({ testKey, name, passed, failure, steps, statedSteps, stepsReason, isSteady, ticks, ns, answers, keeps }) => ({
          key: testKey,
          name: name ?? undefined,
          passed,
          failure,
          steps,
          ticks,
          ns,
          answers: answers ? answersInput.parse(JSON.parse(answers)) : [],
          keeps,
          statedSteps,
          stepsReason,
          isSteady,
        })),
        hits: (taken.get(id) ?? []).map(({ site, side, test }: typeof hits.$inferSelect) => ({ siteKey: entryAt(keyOf, site, 'a hit site'), side, testKey: entryAt(testKeyOf, test, 'a hit test') })),
        entered: (enteredBy.get(id) ?? []).map(({ unit, test }) => ({ unit, testKey: entryAt(testKeyOf, test, 'an entering test') })),
        verdicts: (judged.get(id) ?? []).map(({ site, status, catcher, backup, reruns, basisHash, readHash, readGeneration, readCount, isReused, deferredTo }) => ({
          readHash: readHash ?? undefined,
          key: entryAt(keyOf, site, 'a judged site'),
          status,
          catcher: catcher ? entryAt(testKeyOf, catcher, 'a catching test') : null,
          backup: backup ? entryAt(testKeyOf, backup, 'a backup test') : null,
          reruns,
          basis: basisHash,
          reads: { generation: readGeneration, count: readCount },
          isReused,
          deferred: deferredTo,
        })),
        sequence: sequenceOf(path),
        reads: (read.get(id) ?? []).map(({ path: readPath, hash: readHash }) => ({ path: readPath, hash: readHash })),
        reused,
        rerunFailing: (tests.get(id) ?? []).filter(({ rerunFailed }) => rerunFailed).map(({ testKey }) => testKey),
        passes: (counted.get(id) ?? []).map(({ site, side, passes: count }) => ({ siteKey: entryAt(keyOf, site, 'a passed site'), side, passes: count })),
        outside: (loadedOutside.get(id) ?? []).map(({ path: loaded }) => loaded),
        changed: (changedDuring.get(id) ?? []).map(({ path: source }) => source),
        properties: (declared.get(id) ?? []).map(({ name }) => name),
        assignees: (judgedUnder.get(id) ?? []).map(({ source, assignee }) => ({ source, assignee })),
      }))
    return byPath(parts)
  })
}

// Every test file's judged part, in path order, with the sides its tests took only when the caller reads them, since they are most of the record.
export const getJudged = (db: Record, { withHits }: { withHits: boolean }): Judged[] => partsIn(db, { withHits, path: null })

// One test file's judged part without the sides its tests took, or none before the file has one.
// What a record compares to keep a test file's part as it stands: its hash and failure, its tests' outcomes and what it read, or null before the file has a part.
export type PartStamp = { hash: string; failure: string | null; tests: { key: string; passed: boolean }[]; reads: { path: string; hash: string }[] }

export const getPartStampNullable = (db: Record, path: string): PartStamp | null => {
  return db.transaction((tx) => {
    const [file] = tx.select({ id: testFiles.id, hash: testFiles.hash, failure: testFiles.failure }).from(testFiles).where(eq(testFiles.path, path)).limit(1).all()
    if (!file) return null
    const tests = tx.select({ key: testRuns.testKey, passed: testRuns.passed }).from(testRuns).where(eq(testRuns.testFile, file.id)).all()
    const reads = tx.select({ path: testFileReads.path, hash: testFileReads.hash }).from(testFileReads).where(eq(testFileReads.testFile, file.id)).all()
    return { hash: file.hash, failure: file.failure, tests, reads }
  })
}

export const getJudgedNullable = (db: Record, path: string): Judged | undefined => {
  const [part] = partsIn(db, { withHits: false, path })
  return part
}
