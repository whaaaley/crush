import type { Judged } from '../judge/judge.schema.ts'

export const byPath = <T extends { file: string }>(parts: T[]): T[] => parts.toSorted((left, right) => left.file.localeCompare(right.file))

// One row as comparable text, its fields in name order and a flag as the integer stored, so a row read back and one about to be written compare whatever order or type either lists them in.
const rowTextOf = (row: object): string => {
  return JSON.stringify(
    Object.entries(row)
      // oxlint-disable-next-line typescript/no-unsafe-return -- a row of any table is compared field by field, whatever its columns hold
      .map(([name, value]) => [name, typeof value === 'boolean' ? Number(value) : value])
      .toSorted(([left], [right]) => String(left).localeCompare(String(right))),
  )
}

// A test file's part as one comparable text: every row it writes but its tests' timings, each table's rows sorted.
type PartRows = { runs: object[]; taken: string[]; entered: object[]; passes: object[]; reads: object[]; outside: object[]; changed: object[]; properties: object[] }

export const partTextOf = ({ taken, ...rows }: PartRows): string => JSON.stringify([taken.toSorted(), ...Object.values(rows).map((table) => table.map(rowTextOf).toSorted())])

// Hits have a fixed shape. Comparing tuples avoids sorting three property names for every hit in both copies of a part.
export const hitTextOf = (site: number, side: Judged['hits'][number]['side'], testKey: string | undefined): string => JSON.stringify([site, side, testKey])

type PartFromInput = Pick<Judged, 'entered' | 'reads' | 'passes' | 'outside' | 'changed' | 'properties'> & {
  runs: { testKey: string; ns: number }[]
  taken: Judged['hits']
  siteOf: ReadonlyMap<string, number>
}

// The part a run is about to write without its verdicts, which `setJudged` writes apart, leaving out a row for a site no plan names and a hit by a test this file did not run.
export const partFrom = ({ runs, taken, entered, reads, passes, outside, changed, properties, siteOf }: PartFromInput): string => {
  const keys = new Set(runs.map(({ testKey }) => testKey))
  return partTextOf({
    runs: runs.map(({ ns: _ns, ...run }) => run),
    taken: taken.flatMap(({ siteKey, side, testKey }) => {
      const site = siteOf.get(siteKey)
      return site && keys.has(testKey) ? [hitTextOf(site, side, testKey)] : []
    }),
    entered: entered.filter(({ testKey }) => keys.has(testKey)).map(({ unit, testKey }) => ({ unit, testKey })),
    passes: passes.flatMap(({ siteKey, side, passes: count }) => {
      const site = siteOf.get(siteKey)
      return site ? [{ site, side, passes: count }] : []
    }),
    reads: reads.map(({ path, hash }) => ({ path, hash })),
    outside: outside.map((path) => ({ path })),
    changed: changed.map((path) => ({ path })),
    properties: [...new Set(properties)].map((name) => ({ name })),
  })
}
