import { asc, eq, inArray, sql } from 'drizzle-orm'
import { decodedOf, encodedOf } from '../../capture/capture.operations.ts'
import { type CallStep, exportCallOutput, type ExportCallInput, type ExportCallOutput } from '../../capture/capture.schema.ts'
import { exportCallSteps, exportCalls, testFiles } from '../../crush.tables.ts'
import { entryAt } from '../../utils/lookup.ts'
import { siteKeysOf } from './plan.db.ts'
import { chunksOf, type Reader, type Record, type WriteTransaction } from './record.db.ts'

// The id after the largest the calls table holds, from which a file's calls are numbered before they are written.
// A call's parent is an earlier call of the same write, so its id must be known before the chunk holding both is inserted, which a returned id cannot give.
const firstCallIdOf = (db: Reader): number => {
  const [row] = db
    .select({ last: sql<number | null>`max(${exportCalls.id})` })
    .from(exportCalls)
    .all()
  return (row?.last ?? 0) + 1
}

// Serialize snapshots before taking SQLite's writer lock.
type PreparedCall = Omit<ExportCallInput, 'args' | 'result'> & { args: string; result: string }

export const prepareExportCalls = (calls: ExportCallInput[]): PreparedCall[] => calls.map(({ args, result, ...call }) => ({ ...call, args: encodedOf(args), result: encodedOf(result) }))

// Replaces one file's calls and steps within the same transaction as its part.
export const writeExportCalls = (tx: WriteTransaction, testFile: number, calls: PreparedCall[], siteOf: ReadonlyMap<string, number>): void => {
  // Delete the steps as one list before deleting the calls, so the cascade has no steps to walk per call.
  const previous = tx.select({ id: exportCalls.id }).from(exportCalls).where(eq(exportCalls.testFile, testFile))
  tx.delete(exportCallSteps).where(inArray(exportCallSteps.call, previous)).run()
  tx.delete(exportCalls).where(eq(exportCalls.testFile, testFile)).run()
  if (!calls.length) return

  const firstCall = firstCallIdOf(tx)
  const callRows = calls.map(({ steps: _steps, parent, ...call }, position) => ({
    id: firstCall + position,
    testFile,
    position,
    ...call,
    parent: parent === null ? null : firstCall + parent,
  }))
  // A step at a site the plan no longer names cannot be stored, so it goes, and the steps after it keep their numbers.
  const stepRows = calls.flatMap(({ steps }, position) => {
    return steps.flatMap(({ step, siteKey, side, passes }) => {
      const site = siteOf.get(siteKey)
      return site ? [{ call: firstCall + position, step, site, side, passes }] : []
    })
  })
  for (const chunk of chunksOf(callRows)) tx.insert(exportCalls).values(chunk).run()
  for (const chunk of chunksOf(stepRows)) tx.insert(exportCallSteps).values(chunk).run()
}

// Every call the record's baselines kept, by test file and position, each value decoded and parsed where it leaves the record, its whole path its own steps merged with every descendant's by step.
export const getExportCalls = (db: Record): ExportCallOutput[] => {
  return db.transaction((tx) => {
    const siteKeyOf = siteKeysOf(tx)
    const stepRows = tx.select().from(exportCallSteps).orderBy(asc(exportCallSteps.call), asc(exportCallSteps.step)).all()
    const stepsOf = Map.groupBy(
      stepRows.map(({ call, step, site, side, passes }) => ({ call, step, siteKey: entryAt(siteKeyOf, site, `the site ${site}`), side, passes })),
      ({ call }) => call,
    )
    const rows = tx
      .select({
        id: exportCalls.id,
        file: testFiles.path,
        position: exportCalls.position,
        exportKey: exportCalls.exportKey,
        testKey: exportCalls.testKey,
        parent: exportCalls.parent,
        depth: exportCalls.depth,
        args: exportCalls.args,
        outcome: exportCalls.outcome,
        result: exportCalls.result,
        thrownAt: exportCalls.thrownAt,
        isPathCut: exportCalls.isPathCut,
      })
      .from(exportCalls)
      .innerJoin(testFiles, eq(exportCalls.testFile, testFiles.id))
      .orderBy(asc(testFiles.path), asc(exportCalls.position))
      .all()
    const positionOf = new Map(rows.map(({ id, position }) => [id, position]))
    const childrenOf = Map.groupBy(rows, ({ parent }) => parent)
    const ownOf = (id: number): CallStep[] => (stepsOf.get(id) ?? []).map(({ call: _call, ...step }) => step)
    // A child always began after its parent, so a walk down the children ends.
    const pathOf = (id: number): CallStep[] => [...ownOf(id), ...(childrenOf.get(id) ?? []).flatMap((child) => pathOf(child.id))]
    // A merged path is cut wherever any call inside it stopped keeping steps.
    const isCutOf = (row: (typeof rows)[number]): boolean => row.isPathCut || (childrenOf.get(row.id) ?? []).some(isCutOf)
    return rows.map((row) => {
      const { id, parent, args, result, ...call } = row
      return exportCallOutput.parse({
        ...call,
        isPathCut: isCutOf(row),
        parent: parent === null ? null : entryAt(positionOf, parent, `the parent call ${parent}`),
        args: decodedOf(args),
        result: decodedOf(result),
        steps: ownOf(id),
        path: pathOf(id).toSorted((left, right) => left.step - right.step),
      })
    })
  })
}
