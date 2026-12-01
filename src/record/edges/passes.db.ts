import { eq } from 'drizzle-orm'
import { type judgePasses, passesEnded } from '../../crush.tables.ts'
import { CrushError } from '../../utils/errors.ts'
import { type Clock, retried, systemClock } from '../../utils/retry.ts'
import { safe } from '../../utils/safe.ts'
import type { Record } from './record.db.ts'

export type JudgePass = (typeof judgePasses)[number]

// A pass can run as long as the slowest shard judges, so a shard waits for the others well past any one pass, and a shard killed outright stops the others only once this runs out.
const waitMs = 24 * 60 * 60 * 1000

// How long a shard waits between looks at the passes the others ended.
const pollMs = 100

// The passes a killed run's shards ended would let this run's shards go on before the others, so a run starts by clearing them.
export const clearPasses = (db: Record): void => {
  db.delete(passesEnded).run()
}

export type PassEndInput = { pass: JudgePass; shard: number; failure: string | null }

export const setPassEnded = (db: Record, { pass, shard, failure }: PassEndInput): void => {
  db.insert(passesEnded).values({ pass, shard, failure }).onConflictDoNothing().run()
}

export class PassRunning extends CrushError {}

export type PassWaitInput = { pass: JudgePass; shards: number }

// Waits until every shard has ended the pass, answering the first shard's failure, so no shard starts the next pass on a part another left unwritten.
export const passEnded = async (db: Record, { pass, shards }: PassWaitInput, clock: Clock = systemClock): Promise<Error | null> => {
  const run = (): Error | null => {
    const { data: ended, error } = safe(() => db.select().from(passesEnded).where(eq(passesEnded.pass, pass)).all())
    if (error) return error
    const failed = ended.find(({ failure }) => failure !== null)
    if (failed) return new CrushError(`shard ${failed.shard} failed its ${pass} pass: ${failed.failure}`)
    return ended.length < shards ? new PassRunning(`${shards - ended.length} of ${shards} shards still in the ${pass} pass after ${waitMs} ms`) : null
  }

  return await retried({ run, isRetried: (error) => error instanceof PassRunning, waitMs, intervalMs: pollMs, clock })
}
