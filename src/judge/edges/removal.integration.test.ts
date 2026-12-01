import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vite-plus/test'
import { itemAt } from '../../utils/lookup.ts'

const crushRoot = join(import.meta.dirname, '../../..')
const fixture = join(import.meta.dirname, '../fixtures/removal')

// Matches an `id:` line of the report's question annotations, capturing the id.
const questionIdLinePattern = /^\s*id: (.+)$/gm

// The removal fixture's tests, none stating meta.answers, judged once with the default settings.
describe('All Removal Tests', () => {
  let ids: string[] = []

  beforeAll(() => {
    rmSync(join(fixture, '.crush'), { recursive: true, force: true })
    for (const phase of ['judge', 'questions']) {
      const args = ['test', '--run', '--root', fixture, '--config', join(fixture, 'vitest.config.ts'), '--project', phase]
      const { stdout, stderr } = spawnSync('vp', args, { cwd: crushRoot, encoding: 'utf8', timeout: 120_000, killSignal: 'SIGKILL' })
      if (phase === 'questions') ids = [...`${stdout}${stderr}`.matchAll(questionIdLinePattern)].map((match) => itemAt(match, 1))
    }
  }, 600_000)

  it('asks no catching test which question it answers', () => {
    expect(ids.filter((id) => id.startsWith('answers|'))).toEqual([])
  })

  it('asks to remove a test with no answer whose catches another kept test also makes', () => {
    expect(ids).toContain('test|sign.check.ts||0|three gives one')
  })

  it('asks to remove a test that reaches no code at all', () => {
    expect(ids).toContain('test|sign.check.ts||0|checks nothing')
  })

  it('keeps the tests each side of the fork needs', () => {
    expect(ids.filter((id) => id.includes('a positive number gives one') || id.includes('zero gives zero'))).toEqual([])
  })

  it('keeps the only test reading an exported pattern, which reaches no mutation site', () => {
    expect([ids.filter((id) => id.startsWith('untested|')), ids.includes('test|sign.check.ts||0|matches a sign character')]).toEqual([[], false])
  })

  it('keeps a test reading a pattern through a case table or a hook, whose reader is named by its file', () => {
    expect(ids.filter((id) => id.startsWith('test|minus.check.ts') || id.startsWith('test|plus.check.ts'))).toEqual([])
  })

  it('keeps a redundant test that states a reason to stay', () => {
    expect(ids).not.toContain('test|sign.check.ts||0|four gives one')
  })
})
