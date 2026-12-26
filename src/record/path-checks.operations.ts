import { encodedOf, snapshotOf, uncloned } from '../capture/capture.operations.ts'
import type { CallStep, ExportCallOutput } from '../capture/capture.schema.ts'
import { itemAt } from '../utils/lookup.ts'

const replayableExportsOf = (calls: readonly ExportCallOutput[]): Map<string, ExportCallOutput[]> => {
  return Map.groupBy(
    calls.filter(({ args, isPathCut }) => !isPathCut && !args.includes(uncloned)),
    ({ exportKey }) => exportKey,
  )
}

// How many calls of each export the path checks leave out for an argument crush could not copy, which no verdict compared.
export const uncomparedOf = (calls: readonly ExportCallOutput[]): Map<string, number> => {
  const counts = new Map<string, number>()
  for (const { exportKey, args, isPathCut } of calls) {
    if (!isPathCut && args.includes(uncloned)) counts.set(exportKey, (counts.get(exportKey) ?? 0) + 1)
  }

  return counts
}

const outputOf = ({ outcome, result }: ExportCallOutput): string | null => (outcome === 'returned' && result !== uncloned ? encodedOf(snapshotOf(result)) : null)

type NoSplit = { exportKey: string; siteKey: string; result: ExportCallOutput['result'] }

// Both sides need evidence with one shared return. A call counts once on each side it took.
// A loop's test is taken both ways by any call that iterates, so a site in `loops` is never asked of.
export const noSplitsOf = (calls: readonly ExportCallOutput[], loops: ReadonlySet<string>): NoSplit[] => {
  const findings: NoSplit[] = []
  for (const [exportKey, own] of replayableExportsOf(calls)) {
    const forks = new Map<string, Map<CallStep['side'], ExportCallOutput[]>>()
    for (const call of own) {
      for (const [siteKey, steps] of Map.groupBy(call.steps, ({ siteKey }) => siteKey)) {
        const sides = forks.get(siteKey) ?? new Map<CallStep['side'], ExportCallOutput[]>()
        for (const side of new Set(steps.map((step) => step.side))) {
          const takingSide = sides.get(side) ?? []
          takingSide.push(call)
          sides.set(side, takingSide)
        }
        forks.set(siteKey, sides)
      }
    }
    for (const [siteKey, sides] of forks) {
      if (loops.has(siteKey)) continue
      const onTrue = sides.get('true')
      const onFalse = sides.get('false')
      if (!onTrue || !onFalse) continue
      const outputs = new Set([...onTrue, ...onFalse].map(outputOf))
      if (outputs.size === 1 && !outputs.has(null)) findings.push({ exportKey, siteKey, result: itemAt(onTrue, 0).result })
    }
  }
  return findings
}
