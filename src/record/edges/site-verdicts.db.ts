import { eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { siteVerdicts, sites } from '../../crush.tables.ts'
import type { Judged } from '../../judge/judge.schema.ts'
import { siteIdsFor } from './plan.db.ts'
import { chunksOf, type Reader, type Record } from './record.db.ts'

// One site's verdict as the record keeps it, by its key, with the basis it rests on.
export type SiteVerdict = Pick<Judged['verdicts'][number], 'key' | 'status' | 'catcher' | 'backup' | 'reruns' | 'basis'> & { owner: string | null; readUnits: string[]; readsHash: string; isReused: boolean; isBackupSearched: boolean }

// The read units are stored as a JSON list of unit keys.
const readUnitsInput = z.array(z.string())

// The verdicts the record holds for the named sites, by key, a site with none left out.
export const getSiteVerdicts = (db: Reader, keys: readonly string[]): Map<string, SiteVerdict> => {
  const rows = chunksOf(keys.map((key) => ({ key }))).flatMap((chunk) => {
    return db
      .select({
        key: sites.siteKey,
        status: siteVerdicts.status,
        catcher: siteVerdicts.catcherKey,
        backup: siteVerdicts.backupKey,
        reruns: siteVerdicts.reruns,
        basis: siteVerdicts.basisHash,
        owner: siteVerdicts.ownerFile,
        readUnits: siteVerdicts.readUnits,
        readsHash: siteVerdicts.readsHash,
        isReused: siteVerdicts.isReused,
        isBackupSearched: siteVerdicts.isBackupSearched,
      })
      .from(siteVerdicts)
      .innerJoin(sites, eq(siteVerdicts.site, sites.id))
      .where(
        inArray(
          sites.siteKey,
          chunk.map(({ key }) => key),
        ),
      )
      .all()
  })
  // Verdicts whose riders are the same read the same units, so each distinct list is parsed once and shared, never written to.
  const parsed = new Map<string, string[]>()
  const unitsOf = (text: string): string[] => {
    const held = parsed.get(text)
    if (held) return held
    const units = readUnitsInput.parse(JSON.parse(text))
    parsed.set(text, units)
    return units
  }
  return new Map(rows.map(({ readUnits, ...row }) => [row.key, { ...row, readUnits: unitsOf(readUnits) }]))
}

// Saves each site's verdict, replacing the one before, in one transaction.
export const setSiteVerdicts = (db: Record, verdicts: readonly SiteVerdict[]): void => {
  db.transaction(
    (tx) => {
      const siteOf = siteIdsFor(
        tx,
        verdicts.map(({ key }) => key),
      )
      const rows = verdicts.flatMap(({ key, status, catcher, backup, reruns, basis, owner, readUnits, readsHash, isReused, isBackupSearched }) => {
        const site = siteOf.get(key)
        return site ? [{ site, status, catcherKey: catcher, backupKey: backup, reruns, basisHash: basis, ownerFile: owner, readUnits: JSON.stringify(readUnits), readsHash, isReused, isBackupSearched }] : []
      })
      const set = {
        status: sql`excluded.status`,
        catcherKey: sql`excluded.catcher_key`,
        backupKey: sql`excluded.backup_key`,
        reruns: sql`excluded.reruns`,
        basisHash: sql`excluded.basis_hash`,
        ownerFile: sql`excluded.owner_file`,
        readUnits: sql`excluded.read_units`,
        readsHash: sql`excluded.reads_hash`,
        isReused: sql`excluded.is_reused`,
        isBackupSearched: sql`excluded.is_backup_searched`,
      }
      for (const chunk of chunksOf(rows)) {
        tx.insert(siteVerdicts).values(chunk).onConflictDoUpdate({ target: siteVerdicts.site, set }).run()
      }
    },
    { behavior: 'immediate' },
  )
}
