import { and, asc, eq, inArray } from 'drizzle-orm'
import { pluginFindings } from '../../crush.tables.ts'
import { chunksOf, type Record } from './record.db.ts'

export type Finding = Omit<typeof pluginFindings.$inferInsert, 'findingKey' | 'plugin'> & { key: string }

type StoredFinding = Finding & { plugin: string }

type SetFindingsInput = { plugin: string; targets: readonly string[]; findings: Finding[] }

// Replaces one plugin's findings for the targets it ran with what it found, leaving every other plugin's and target's as they were, so a site two targets reach keeps the evidence of each.
export const setFindings = (db: Record, { plugin, targets, findings }: SetFindingsInput): void => {
  db.transaction(
    (tx) => {
      const targetChunks = chunksOf(targets.map((target) => ({ target }))).map((chunk) => chunk.map(({ target }) => target))
      for (const chunk of targetChunks) {
        const ran = and(eq(pluginFindings.plugin, plugin), inArray(pluginFindings.target, chunk))
        tx.delete(pluginFindings).where(ran).run()
      }

      for (const chunk of chunksOf(findings)) {
        const rows = chunk.map(({ key, ...finding }) => Object.assign(finding, { findingKey: key, plugin }))
        tx.insert(pluginFindings).values(rows).run()
      }
    },
    { behavior: 'immediate' },
  )
}

export const getFindings = (db: Record): StoredFinding[] => {
  return db
    .select()
    .from(pluginFindings)
    .orderBy(asc(pluginFindings.findingKey), asc(pluginFindings.target))
    .all()
    .map(({ findingKey, ...finding }) => Object.assign(finding, { key: findingKey }))
}
