import { eq } from 'drizzle-orm'
import { judgedState, testFiles } from '../../crush.tables.ts'
import type { Reader, Record } from './record.db.ts'

// The state the last clean judge judged, once a whole record since kept every part as it was, or null otherwise.
export const getRecordedStateNullable = (db: Reader): string | null => {
  const [row] = db.select().from(judgedState).where(eq(judgedState.isRecorded, true)).limit(1).all()
  return row?.hash ?? null
}

// Saves the state a judge finished cleanly on, waiting for a record to confirm it, and replaces the last.
export const setJudgedState = (db: Record, hash: string): void => {
  db.transaction(
    (tx) => {
      tx.delete(judgedState).run()
      tx.insert(judgedState).values({ hash, isRecorded: false }).run()
    },
    { behavior: 'immediate' },
  )
}

// A judge that skipped consumes the record's confirmation, so a later judge with no record between judges again.
export const clearRecordedState = (db: Record): void => {
  db.update(judgedState).set({ isRecorded: false }).run()
}

// Confirms the judged state once a record ran every test file the record holds and wrote no part, which would have cleared the state.
export const setRecordedState = (db: Record, ran: ReadonlySet<string>): void => {
  const held = db.select({ path: testFiles.path }).from(testFiles).all()
  if (!held.length || !held.every(({ path }) => ran.has(path))) return
  db.update(judgedState).set({ isRecorded: true }).run()
}
