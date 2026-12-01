import { inArray, type SQLWrapper } from 'drizzle-orm'
import { hits } from '../../crush.tables.ts'
import type { Record } from './record.db.ts'

export const clearHitsFor = (db: Pick<Record, 'delete'>, sites: SQLWrapper): void => {
  db.delete(hits).where(inArray(hits.site, sites)).run()
}
