import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vite-plus/test'

const crushRoot = resolve(import.meta.dirname, '../../..')
const base = realpathSync(mkdtempSync(join(tmpdir(), 'crush-symlink-')))
const link = join(base, 'link')

const configText = `import { defineConfig } from 'vite-plus'
import { judgeProject, questionsProject, recordProject } from ${JSON.stringify(join(crushRoot, 'src/judge/edges/plugin.ts'))}
const options = { root: ${JSON.stringify(link)}, include: ['src/*.test.ts'], entries: [], steps: false }
export default defineConfig(({ mode }) => ({ test: { projects: [mode === 'record' ? recordProject(options) : mode === 'judge' ? judgeProject(options) : questionsProject(options)] } }))
`

const write = (path: string, text: string): void => writeFileSync(join(base, 'real', path), text)

mkdirSync(join(base, 'real/src'), { recursive: true })
symlinkSync(join(base, 'real'), link)
symlinkSync(join(crushRoot, 'node_modules'), join(base, 'real/node_modules'))
write('package.json', JSON.stringify({ name: 'linked', private: true, type: 'module' }))
write('vite.config.ts', configText)
for (const name of ['scale', 'shift']) {
  write(`src/${name}.ts`, `export const ${name} = (n: number): number => (n > 0 ? n * 2 : 1)\n`)
  write(`src/${name}.test.ts`, `import { expect, it } from 'vite-plus/test'\nimport { ${name} } from './${name}.ts'\nit('runs ${name}', () => expect(${name}(1)).toBeTruthy())\n`)
}

// What one command, started in the symlinked folder, prints of each source and test.
const ran = (mode: string, related: string[] = []): string => {
  const command = related.length ? ['test', 'related', ...related] : ['test']
  const { stdout, stderr } = spawnSync('vp', [...command, '--run', '--mode', mode, '--reporter', 'verbose'], { cwd: link, encoding: 'utf8', timeout: 120_000 })
  return stdout + stderr
}

const askedIn = (output: string): string[] => ['src/scale.ts', 'src/shift.ts'].filter((path) => output.includes(`side|${path}|`))

afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('a project behind a symlink', () => {
  it('asks its questions as any project does, and removes none of the code its tests reach', { meta: { steps: 0 }, timeout: 360_000 }, () => {
    ran('record')
    ran('judge')
    const output = ran('questions')
    expect({ asked: askedIn(output), unused: output.includes('id: remove|') }).toEqual({ asked: ['src/scale.ts', 'src/shift.ts'], unused: false })
  })

  const forms = [
    { form: 'from the folder', path: 'src/scale.ts' },
    { form: 'through the symlink', path: join(link, 'src/scale.ts') },
    { form: 'by its real path', path: join(base, 'real/src/scale.ts') },
  ]

  it.each(forms)('runs a related command on a path named $form', { meta: { steps: 0 }, timeout: 360_000 }, ({ path }) => {
    const recorded = ran('record', [path])
    ran('judge', [path])
    const asked = askedIn(ran('questions', [path]))
    expect({ isRun: recorded.includes('runs scale'), isOtherRun: recorded.includes('runs shift'), asked }).toEqual({ isRun: true, isOtherRun: false, asked: ['src/scale.ts'] })
  })
})
