import { inject, it } from 'vite-plus/test'
import { stressesIn } from '../stresses/edges/stresses.record.ts'
import { recordPathOf, rootProvideKey } from './edges/vitest.ts'
import { phaseRootInput } from './judge.schema.ts'

// How many tests each mutator and the crushes drive, read from the saved record and printed one line per check straight to the terminal, since Vitest shows neither a passing test's annotations nor its console output.
const root = phaseRootInput.parse(inject(rootProvideKey))

it('stresses', () => {
  const { data: rows, error } = stressesIn(recordPathOf(root))
  if (error) throw error
  process.stdout.write(rows.map(({ check, cases, caught, mutants }) => `${check}: ${cases} cases, ${caught}/${mutants} caught\n`).join(''))
})
