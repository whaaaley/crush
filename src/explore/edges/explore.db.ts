import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { uncloned } from '../../capture/capture.operations.ts'
import { exploreFindings, exploreRuns } from '../../crush.tables.ts'
import { getExportCalls } from '../../record/edges/calls.db.ts'
import { chunksOf, type Record } from '../../record/edges/record.db.ts'

// Replayable argument lists in baseline order, leaving out only calls with an uncloned argument.
export const getSeeds = (db: Record): Map<string, unknown[][]> => {
  const seeds = new Map<string, unknown[][]>()
  for (const { exportKey, args } of getExportCalls(db)) {
    if (args.includes(uncloned)) continue
    const lists = seeds.get(exportKey) ?? []
    lists.push(args)
    seeds.set(exportKey, lists)
  }

  return seeds
}

// Exports with captured calls and no replayable argument list.
export const getUnreplayable = (db: Record): string[] => {
  const byExport = Map.groupBy(getExportCalls(db), ({ exportKey }) => exportKey)
  return [...byExport].flatMap(([key, calls]) => (calls.every(({ args }) => args.includes(uncloned)) ? [key] : [])).toSorted()
}

// Each throw site a baseline's call raised, as `path:line`, which explore counts as covered; a thrown value that is no Error has no site.
export const getCovered = (db: Record): Set<string> => new Set(getExportCalls(db).flatMap(({ thrownAt }) => thrownAt ?? []))

// The timing table describes the current Explore invocation.
export const clearExploreRuns = (db: Record): void => {
  db.delete(exploreRuns).run()
}

// One target invocation's elapsed time, timestamp and stopping reason.
type ExploreRun = { key: string; ms: number; at: number; stopped: string | null }

export const setExploreRun = (db: Record, { key, ms, at, stopped }: ExploreRun): void => {
  const exploredAt = new Date(at)
  db.insert(exploreRuns)
    .values({ targetKey: key, ms, exploredAt, stopped })
    .onConflictDoUpdate({ target: exploreRuns.targetKey, set: { ms: sql`${exploreRuns.ms} + ${ms}`, exploredAt, stopped } })
    .run()
}

export type Finding = Omit<typeof exploreFindings.$inferInsert, 'findingKey' | 'plugin'> & { key: string }

type StoredFinding = Finding & { plugin: string }

type SetFindingsInput = { plugin: string; targets: readonly string[]; findings: Finding[] }

// Replaces one plugin's findings for the targets it ran with what it found, leaving every other plugin's and target's as they were, so a site two targets reach keeps the evidence of each.
export const setFindings = (db: Record, { plugin, targets, findings }: SetFindingsInput): void => {
  db.transaction(
    (tx) => {
      const targetChunks = chunksOf(targets.map((target) => ({ target }))).map((chunk) => chunk.map(({ target }) => target))
      for (const chunk of targetChunks) {
        const ran = and(eq(exploreFindings.plugin, plugin), inArray(exploreFindings.target, chunk))
        tx.delete(exploreFindings).where(ran).run()
      }

      for (const chunk of chunksOf(findings)) {
        const rows = chunk.map(({ key, ...finding }) => Object.assign(finding, { findingKey: key, plugin }))
        tx.insert(exploreFindings).values(rows).run()
      }
    },
    { behavior: 'immediate' },
  )
}

export const getFindings = (db: Record): StoredFinding[] => {
  return db
    .select()
    .from(exploreFindings)
    .orderBy(asc(exploreFindings.findingKey), asc(exploreFindings.target))
    .all()
    .map(({ findingKey, ...finding }) => Object.assign(finding, { key: findingKey }))
}
