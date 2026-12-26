import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'

const planted = join(import.meta.dirname, '../fixtures/planted')

// The kinds that say a test misses a change, which every good source's tests must leave unasked.
const mutationKinds: ReadonlySet<string> = new Set(['crush', 'reach', 'call', 'side', 'tell', 'matter', 'behavior'])

// The kinds a fixture asks whatever its tests do, since its tests state no steps and its config names no entries.
const setupKinds: ReadonlySet<string> = new Set(['steps', 'testonly'])

// The failing sources whose planted fault no question asks about; a check that starts asking one fails here until the list drops it.
// `same-result.ts` stays on it on purpose, since functions that share a result by design drew far more questions than faults.
const unbuilt = [
  'behavior.ts',
  'excluded-field.ts',
  'implied.ts',
  'loop-decision.ts',
  'loop-scan.ts',
  'misplaced-when.ts',
  'repeated-cases.ts',
  'repeated-walk.ts',
  'same-result.ts',
  'side-effect.ts',
  'single-use.ts',
  'steps-outside.ts',
  'uncovered-case.ts',
  'unneeded.ts',
  'wide-input.ts',
  'workflow-underived.ts',
]

// Matches a printed question id's kind and file.
const askedPattern = /id: ([a-z-]+)\|([^|]+)\|/g

type Asked = { kind: string; file: string }

const askedIn = (folder: string): Asked[] => {
  const cwd = join(planted, folder)
  spawnSync('vp', ['test', '--run', '--mode', 'judge', '--project', 'judge'], { cwd, encoding: 'utf8', timeout: 600_000 })
  const { stdout, stderr } = spawnSync('vp', ['test', '--run', '--mode', 'questions', '--project', 'questions'], { cwd, encoding: 'utf8', timeout: 600_000, maxBuffer: 64 * 1024 * 1024 })
  return [...(stdout + stderr).matchAll(askedPattern)].map(([, kind = '', file = '']) => ({ kind, file }))
}

const sourcesIn = (folder: string): string[] => {
  const isSource = (name: string): boolean => name.endsWith('.ts') && !name.endsWith('.check.ts') && name !== 'vitest.config.ts'

  return readdirSync(join(planted, folder)).filter(isSource).toSorted()
}

describe('All Planted Tests', () => {
  it('asks no good source a question its tests should have answered', { meta: { steps: 0 }, timeout: 900_000 }, () => {
    // Act
    const asked = askedIn('good').filter(({ kind }) => mutationKinds.has(kind))

    // Assert
    expect(asked).toEqual([])
  })

  it('asks every failing source about its planted fault, apart from the checks crush has not built', { meta: { steps: 0 }, timeout: 900_000 }, () => {
    // Act
    const asking = new Set(
      askedIn('failing')
        .filter(({ kind }) => !setupKinds.has(kind))
        .map(({ file }) => file),
    )

    // Assert
    expect(sourcesIn('failing').filter((file) => !asking.has(file))).toEqual(unbuilt)
  })
})
