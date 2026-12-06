import { and, asc, inArray, notInArray, sql } from 'drizzle-orm'
import type { SQLiteInsertValue } from 'drizzle-orm/sqlite-core'
import { forcings, planCodes, planCrushDedents, planCrushEdits, planCrushes, planPoints, planSwitches, planTests, planUnits, sites, sources } from '../../crush.tables.ts'
import type { PlanFileInput, PlanInput, PlanTestInput, UnitInput } from '../../instrument/instrument.schema.ts'
import { pointKeyOf } from '../../judge/judge.operations.ts'
import { entryAt } from '../../utils/lookup.ts'
import { clearHitsFor } from './hits.db.ts'
import { chunksOf, type Reader, type Record } from './record.db.ts'

type Forcing = (typeof forcings)[number]

export const forcedOf = (forced: boolean | 'once'): Forcing => (forced === 'once' ? 'once' : forced ? 'true' : 'false')

export const forcingOf = (forced: Forcing): boolean | 'once' => (forced === 'once' ? 'once' : forced === 'true')

// Every site's id by its key.
export const siteIdsOf = (db: Reader): Map<string, number> => {
  return new Map(
    db
      .select({ id: sites.id, siteKey: sites.siteKey })
      .from(sites)
      .all()
      .map(({ id, siteKey }) => [siteKey, id]),
  )
}

// The ids of the sites named by key, a key no site holds left out.
export const siteIdsFor = (db: Reader, keys: readonly string[]): Map<string, number> => {
  return new Map(
    chunksOf(keys.map((siteKey) => ({ siteKey }))).flatMap((chunk) => {
      return db
        .select({ id: sites.id, siteKey: sites.siteKey })
        .from(sites)
        .where(
          inArray(
            sites.siteKey,
            chunk.map(({ siteKey }) => siteKey),
          ),
        )
        .all()
        .map(({ id, siteKey }) => [siteKey, id] as const)
    }),
  )
}

// Site keys by their IDs, optionally restricted to the sites the caller reads.
export const siteKeysOf = (db: Reader, ids?: ReadonlySet<number>): Map<number, string> => {
  const query = db.select({ id: sites.id, siteKey: sites.siteKey }).from(sites)
  const rows = ids
    ? chunksOf([...ids].map((id) => ({ id }))).flatMap((chunk) => {
        return query
          .where(
            inArray(
              sites.id,
              chunk.map(({ id }) => id),
            ),
          )
          .all()
      })
    : query.all()
  return new Map(rows.map(({ id, siteKey }) => [id, siteKey]))
}

type PlanRows = {
  sources: (typeof sources.$inferInsert)[]
  points: (typeof planPoints.$inferInsert)[]
  switches: (typeof planSwitches.$inferInsert)[]
  crushes: SQLiteInsertValue<typeof planCrushes>[]
  edits: (typeof planCrushEdits.$inferInsert)[]
  dedents: (typeof planCrushDedents.$inferInsert)[]
}

// Every planned source's rows by table, each source and crush numbered in planned order.
const planRowsOf = (planned: PlanFileInput[], siteOf: ReadonlyMap<string, number>): PlanRows => {
  const rows: PlanRows = { sources: [], points: [], switches: [], crushes: [], edits: [], dedents: [] }
  let crushId = 0
  for (const [position, { path, hash, points, switches, crushes, left }] of planned.entries()) {
    const source = position + 1
    rows.sources.push({ id: source, path, hash, ...left })
    for (const { index, decision, kind } of points) rows.points.push({ source, site: entryAt(siteOf, pointKeyOf(path, decision), 'a planned point'), counter: index, decision, kind })
    for (const { index, key, mutator, owner, code, replacement, start, line } of switches) {
      rows.switches.push({ source, site: entryAt(siteOf, key, 'a planned switch'), counter: index, mutator, owner, code, replacement, startAt: start, line })
    }

    for (const crush of crushes) {
      crushId += 1
      const { key, side, start, end, forced, edits, dedents, ...rest } = crush
      // A planned side is any text, which the side check constraint refuses outside its list, so it binds as a plain parameter.
      rows.crushes.push({ id: crushId, source, site: entryAt(siteOf, key, 'a planned crush'), ...rest, side: sql`${side}`, startAt: start, endAt: end, forced: forcedOf(forced) })
      for (const edit of edits) rows.edits.push({ crush: crushId, startAt: edit.start, endAt: edit.end, replacement: edit.text })
      for (const dedent of dedents) rows.dedents.push({ crush: crushId, startAt: dedent.start, endAt: dedent.end, width: dedent.by })
    }
  }

  return rows
}

// The whole plan in one transaction, replacing the last; a site the plan no longer names goes, and every row about it with it.
export const setPlan = (db: Record, planned: PlanFileInput[], tests: PlanTestInput[]): void => {
  const units = [...planned, ...tests].flatMap(({ path, units: each }) => each.map(({ index, name, hash }) => ({ counter: index, path, name, hash })))
  const keys = planned.flatMap(({ path, points, switches, crushes }) => [...points.map(({ decision }) => pointKeyOf(path, decision)), ...switches.map(({ key }) => key), ...crushes.map(({ key }) => key)])
  const siteKeys = keys.map((siteKey) => ({ siteKey }))
  db.transaction(
    (tx) => {
      tx.delete(planUnits).run()
      tx.delete(planTests).run()
      for (const chunk of chunksOf(units)) tx.insert(planUnits).values(chunk).run()
      for (const chunk of chunksOf(tests.map(({ path, hash, metadataHash }) => ({ path, hash, metadataHash: metadataHash ?? null })))) tx.insert(planTests).values(chunk).run()
      for (const chunk of chunksOf(siteKeys)) tx.insert(sites).values(chunk).onConflictDoNothing().run()
      const rows = planRowsOf(planned, siteIdsOf(tx))
      tx.delete(sources).run()
      for (const chunk of chunksOf(rows.sources)) tx.insert(sources).values(chunk).run()
      for (const chunk of chunksOf(rows.points)) tx.insert(planPoints).values(chunk).run()
      for (const chunk of chunksOf(rows.switches)) tx.insert(planSwitches).values(chunk).run()
      for (const chunk of chunksOf(rows.crushes)) tx.insert(planCrushes).values(chunk).run()
      for (const chunk of chunksOf(rows.edits)) tx.insert(planCrushEdits).values(chunk).run()
      for (const chunk of chunksOf(rows.dedents)) tx.insert(planCrushDedents).values(chunk).run()
      const isUnplanned = and(
        notInArray(sites.id, tx.select({ site: planPoints.site }).from(planPoints)),
        notInArray(sites.id, tx.select({ site: planSwitches.site }).from(planSwitches)),
        notInArray(sites.id, tx.select({ site: planCrushes.site }).from(planCrushes)),
      )
      // Hits hold no foreign key to their site, so a dropped site's hits go first, before the site they would outlive.
      clearHitsFor(tx, tx.select({ id: sites.id }).from(sites).where(isUnplanned))
      tx.delete(sites).where(isUnplanned).run()
    },
    { behavior: 'immediate' },
  )
}

// One planned file's instrumented code, as the plugin serves it.
export type PlanCode = { path: string; hash: string; code: string }

// Keeps every planned file's instrumented code under the key of the plan it came from, replacing the last plan's.
export const setPlanCodes = (db: Record, planKey: string, codes: readonly PlanCode[]): void => {
  const rows = codes.map(({ path, hash, code }) => ({ path, planKey, hash, code }))
  db.transaction(
    (tx) => {
      tx.delete(planCodes).run()
      for (const chunk of chunksOf(rows)) tx.insert(planCodes).values(chunk).run()
    },
    { behavior: 'immediate' },
  )
}

// The instrumented code the last plan kept, in path order, whatever its plan key.
export const getPlanCodes = (db: Reader): PlanCode[] => {
  const rows = db.select().from(planCodes).orderBy(asc(planCodes.path)).all()
  return rows.map(({ path, hash, code }) => ({ path, hash, code }))
}

// The instrumented code kept under a plan key, in path order, or null when the last plan kept was another.
export const getPlanCodesNullable = (db: Record, planKey: string): PlanCode[] | null => {
  const rows = db.select().from(planCodes).orderBy(asc(planCodes.path)).all()
  if (!rows.length || rows.some((row) => row.planKey !== planKey)) return null
  return rows.map(({ path, hash, code }) => ({ path, hash, code }))
}

// The plan as the plugin last wrote it, every list in the order it was planned in.
export const getPlan = (db: Record, { withRewrites = true }: { withRewrites?: boolean } = {}): PlanInput => {
  return db.transaction((tx) => {
    const keyOf = siteKeysOf(tx)
    const points = Map.groupBy(tx.select().from(planPoints).orderBy(asc(planPoints.id)).all(), ({ source }) => source)
    const switches = Map.groupBy(tx.select().from(planSwitches).orderBy(asc(planSwitches.id)).all(), ({ source }) => source)
    const edits = withRewrites ? Map.groupBy(tx.select().from(planCrushEdits).orderBy(asc(planCrushEdits.id)).all(), ({ crush }) => crush) : undefined
    const dedents = withRewrites ? Map.groupBy(tx.select().from(planCrushDedents).orderBy(asc(planCrushDedents.id)).all(), ({ crush }) => crush) : undefined
    const crushes = Map.groupBy(tx.select().from(planCrushes).orderBy(asc(planCrushes.id)).all(), ({ source }) => source)
    const units = Map.groupBy(tx.select().from(planUnits).orderBy(asc(planUnits.counter)).all(), ({ path }) => path)
    const unitsOf = (path: string): UnitInput[] => (units.get(path) ?? []).map(({ counter, name, hash }) => ({ index: counter, name, hash }))
    return {
      tests: tx
        .select()
        .from(planTests)
        .orderBy(asc(planTests.path))
        .all()
        .map(({ path, hash, metadataHash }) => ({ path, hash, metadataHash: metadataHash ?? undefined, units: unitsOf(path) })),
      files: tx
        .select()
        .from(sources)
        .orderBy(asc(sources.id))
        .all()
        .map(({ id, path, hash, excluded, overlap }) => ({
          path,
          hash,
          left: { excluded, overlap },
          points: (points.get(id) ?? []).map(({ counter, decision, kind }) => ({ index: counter, decision, kind })),
          switches: (switches.get(id) ?? []).map(({ site, counter, mutator, owner, code, replacement, startAt, line }) => ({
            index: counter,
            key: entryAt(keyOf, site, 'a planned switch'),
            mutator,
            owner,
            code,
            replacement,
            start: startAt,
            line,
          })),
          crushes: (crushes.get(id) ?? []).map(({ id: crush, site, crush: name, decision, side, point, startAt, endAt, forced, skips, forcedEffect, owner, code, line }) => ({
            key: entryAt(keyOf, site, 'a planned crush'),
            crush: name,
            decision,
            side,
            point,
            start: startAt,
            end: endAt,
            forced: forcingOf(forced),
            skips,
            forcedEffect: forcedEffect ?? undefined,
            owner,
            code,
            edits: (edits?.get(crush) ?? []).map(({ startAt: from, endAt: to, replacement }) => ({ start: from, end: to, text: replacement })),
            dedents: (dedents?.get(crush) ?? []).map(({ startAt: from, endAt: to, width }) => ({ start: from, end: to, by: width })),
            line,
          })),
          units: unitsOf(path),
        })),
    }
  })
}
