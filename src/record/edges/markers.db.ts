import { eq } from 'drizzle-orm'
import { working } from '../../crush.tables.ts'
import { CrushError } from '../../utils/errors.ts'
import { type Clock, retried, systemClock } from '../../utils/retry.ts'
import { safe, safeAsync } from '../../utils/safe.ts'
import { type MeasureWrite, type Record, writeDirectly } from './record.db.ts'
import { stillWorkingOf } from '../../judge/refusals.ts'

// How long a phase waits for test files still working before it fails rather than read a partial run.
const waitMs = 120_000

// How long a phase waits between looks at the working markers, and a removal between tries past a busy record.
const pollMs = 50

// SQLite's code for a record another connection holds locked, which Drizzle carries on the cause of the error it throws.
const busyCode = 5

// A marker a killed run left standing would hold up this run's phases, so a run starts by clearing them.
export const clearWorking = (db: Record): void => {
  db.delete(working).run()
}

// The test files whose runner still holds a marker, by name.
export const getWorking = (db: Record): string[] => {
  return db
    .select({ name: working.name })
    .from(working)
    .all()
    .map(({ name }) => name)
}

export class StillWorking extends CrushError {}

// Waits until no test file's runner still holds a marker, so a phase never reads the parts before every file has written its own.
export const settled = async (db: Record, clock: Clock = systemClock): Promise<Error | null> => {
  const run = (): Error | null => {
    const { data: names, error } = safe(() => getWorking(db))
    if (error) return error
    return names.length ? new StillWorking(stillWorkingOf(names, waitMs)) : null
  }

  return await retried({ run, isRetried: (error) => error instanceof StillWorking, waitMs, intervalMs: pollMs, clock })
}

const isBusy = (error: unknown): boolean => error instanceof Error && (('errcode' in error && error.errcode === busyCode) || isBusy(error.cause))

// A marker left standing holds up every later phase, so its removal outwaits any writer holding the record past the busy timeout.
const unmark = async (db: Record, name: string, clock: Clock, write: MeasureWrite): Promise<Error | null> => {
  const run = (): Error | null => safe(() => write(() => db.delete(working).where(eq(working.name, name)).run())).error
  return await retried({ run, isRetried: isBusy, waitMs, intervalMs: pollMs, clock })
}

export const markWorking = (db: Record, name: string): void => {
  db.insert(working).values({ name }).onConflictDoNothing().run()
}

export const unmarkWorking = (db: Record, name: string, write: MeasureWrite): Promise<Error | null> => unmark(db, name, systemClock, write)

// Runs one test file's work under a marker that goes whether the work fails, passes, or throws on a broken invariant, answering the first failure.
export const marked = async (db: Record, name: string, work: () => Promise<Error | null>, clock: Clock = systemClock, write: MeasureWrite = writeDirectly): Promise<Error | null> => {
  write(() => markWorking(db, name))
  // A broken invariant still throws out of the work, and a marker left standing holds up every later phase, so the work runs inside safeAsync.
  const { data: failure, error: thrown } = await safeAsync(work)
  const unmarkError = await unmark(db, name, clock, write)
  return thrown ?? failure ?? unmarkError
}
