import { inArray, sql } from 'drizzle-orm'
import { reachEdges, reachNodes } from '../../crush.tables.ts'
import type { ReachChanges } from '../../graph/unused/unused.ts'
import { type ReachEdgeOutput, reachKeyOutput, reachNodeOutput, type ReachNodeOutput } from '../../graph/symbols/symbols.schema.ts'
import { chunksOf, type Reader, type Record } from './record.db.ts'

// The plan step's changes to the whole-project graph in one transaction: removed edges and nodes go first, a removed node's edges with it by cascade, then changed nodes are saved and new edges added.
export const setReachChanges = (db: Record, { removedNodes, savedNodes, removedEdges, addedEdges }: ReachChanges): void => {
  const saved = {
    file: sql`excluded.file`,
    kind: sql`excluded.kind`,
    name: sql`excluded.name`,
    line: sql`excluded.line`,
    parsed: sql`excluded.parsed`,
    ask: sql`excluded.ask`,
    alongside: sql`excluded.alongside`,
    onlyTests: sql`excluded.only_tests`,
    sharedTests: sql`excluded.shared_tests`,
    unnamedTests: sql`excluded.unnamed_tests`,
    patternTests: sql`excluded.pattern_tests`,
  }
  db.transaction(
    (tx) => {
      // Drizzle has no typed row-value comparison, so an edge's two keys match as one pair in SQL.
      for (const chunk of chunksOf(removedEdges)) {
        const pairs = sql.join(
          chunk.map(({ fromKey, toKey }) => sql`(${fromKey}, ${toKey})`),
          sql`, `,
        )
        tx.delete(reachEdges)
          .where(sql`(${reachEdges.fromKey}, ${reachEdges.toKey}) in (values ${pairs})`)
          .run()
      }

      for (const chunk of chunksOf(removedNodes.map((key) => ({ key })))) {
        tx.delete(reachNodes)
          .where(
            inArray(
              reachNodes.nodeKey,
              chunk.map(({ key }) => key),
            ),
          )
          .run()
      }

      for (const chunk of chunksOf(savedNodes)) {
        const rows = chunk.map(({ key, ...node }) => Object.assign(node, { nodeKey: key }))
        tx.insert(reachNodes).values(rows).onConflictDoUpdate({ target: reachNodes.nodeKey, set: saved }).run()
      }
      for (const chunk of chunksOf(addedEdges)) tx.insert(reachEdges).values(chunk).run()
    },
    { behavior: 'immediate' },
  )
}

export const getReachNodes = (db: Reader): ReachNodeOutput[] => {
  return db
    .select()
    .from(reachNodes)
    .all()
    .map(({ nodeKey, ...node }) => reachNodeOutput.parse({ key: nodeKey, ...node }))
}

export const getReachEdges = (db: Reader): ReachEdgeOutput[] => {
  const rows = db.select().from(reachEdges).all()
  const checked = new Set<string>()
  const check = (key: string): void => {
    if (checked.has(key)) return
    reachKeyOutput.parse(key)
    checked.add(key)
  }

  for (const { fromKey, toKey } of rows) {
    check(fromKey)
    check(toKey)
  }

  return rows
}
