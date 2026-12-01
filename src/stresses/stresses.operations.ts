import { outcomeMutatorName } from '../mutators/mutator.names.ts'

export type StressRow = { check: string; cases: number; caught: number; mutants: number }

// One judged site as the rows read it: the row it counts in, its status and the test that first caught it.
export type StressSite = { key: string; check: string; status: string; catcher: string | null }

type StressesInput = { sites: StressSite[]; justified: ReadonlySet<string> }

const byName = (left: string, right: string): number => (left < right ? -1 : Number(left > right))

// Rows most tests first, then by name.
const byCasesThenName = (left: StressRow, right: StressRow): number => right.cases - left.cases || byName(left.check, right.check)

type ChecksInput = { switches: { key: string; mutator: string }[]; crushes: { key: string }[] }[]

// Each planned site's row: a switch's under its mutator, an outcome's under `outcomes`, a crush's under `forkMutants`.
export const checksOf = (files: ChecksInput): Map<string, string> => {
  const switched = files.flatMap(({ switches }) => switches.map(({ key, mutator }) => [key, mutator === outcomeMutatorName ? 'outcomes' : mutator] as const))
  const crushed = files.flatMap(({ crushes }) => crushes.map(({ key }) => [key, 'forkMutants'] as const))
  return new Map([...switched, ...crushed])
}

// Each check's row: the distinct tests that first caught its sites, never a backup, beside its caught sites out of all, most tests first, then by name.
// A justified site is accepted on purpose, so it counts in no row.
export const stressesOf = ({ sites, justified }: StressesInput): StressRow[] => {
  const byCheck = Map.groupBy(
    sites.filter(({ key }) => !justified.has(key)),
    ({ check }) => check,
  )
  const rows = [...byCheck].map(([check, list]) => ({
    check,
    cases: new Set(list.flatMap(({ catcher }) => (catcher ? [catcher] : []))).size,
    caught: list.filter(({ status }) => status === 'caught').length,
    mutants: list.length,
  }))
  return rows.toSorted(byCasesThenName)
}
