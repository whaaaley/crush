import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { hashOf } from '../../record/record.operations.ts'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import {
  configFilePattern,
  judgeProject,
  leavesUninstrumented,
  markedOutside,
  namedPathsOf,
  nativePattern,
  planKeyOf,
  pluginProject,
  questionsProject,
  recordProject,
  sourcePattern,
  sourcesIn,
  testFilePattern,
  toolHashIn,
  relativeImportPattern,
  toolSourcesIn,
  ungatedPattern,
} from './plugin.ts'
import { readJudgeSources } from './judge.fs.ts'
import { pluginMetaKeyProvideKey, removableTestsProvideKey, rootProvideKey, stepsProvideKey } from './vitest.ts'
import { projectResolverOf, reachCacheOf, reachPathsOf } from './reach.ts'
import { dataOf } from '../../utils/safe.testing.ts'

describe('testFilePattern', () => {
  it('matches a test, spec or parity run file, which supply checks and are never planned as sources', { meta: { steps: 0 } }, () => {
    expect(['a.test.ts', 'a.spec.tsx', 'src/parity/corpus.parity.ts', 'src/parity/parity.operations.ts'].map((path) => testFilePattern.test(path))).toEqual([true, true, true, false])
  })
})

describe('toolHashIn', () => {
  it('hashes the tool by its sources from its own folder and their text alone, so a moved checkout keeps every basis', { meta: { steps: 0 } }, () => {
    // Arrange
    const crushSrc = join(import.meta.dirname, '../..')
    const sources = toolSourcesIn(crushSrc).map((path) => `${path}:${hashOf(readFileSync(join(crushSrc, path), 'utf8'))}`)

    // Act & Assert
    expect(toolHashIn(crushSrc)).toBe(hashOf(JSON.stringify(sources)))
  })
})

describe('namedPathsOf', () => {
  it("keeps every path the user names, crush's own judge sources included, and leaves out the command tests crush adds", { meta: { steps: 0 } }, () => {
    const root = join(import.meta.dirname, '../../..')
    const named = ['src/judge/runner.ts', 'src/record/record.operations.ts']
    const added = ['src/judge/report.test.ts', 'src/judge/judge.test.ts']
    const related = [...named, ...added].map((path) => join(root, path))
    expect(namedPathsOf(root, related)).toEqual(named)
  })

  it('names none for a full run', { meta: { steps: 0 } }, () => {
    expect(namedPathsOf('/p', undefined)).toBeNull()
  })
})

describe('nativePattern', () => {
  it('matches the counters and runner, and no other file of the judge', { meta: { steps: 0 } }, () => {
    const paths = ['/c/src/judge/counters.ts', '/c/src/judge/runner.ts', '/c/src/judge/runner.test.ts', '/c/src/judge/report.ts']
    expect(paths.map((path) => nativePattern.test(path))).toEqual([true, true, false, false])
  })

  it("matches the counters and runner of crush's built copy, which carry `.js`", { meta: { steps: 0 } }, () => {
    expect(['/c/dist/judge/counters.js', '/c/dist/judge/runner.js'].map((path) => nativePattern.test(path))).toEqual([true, true])
  })
})

describe('sourcePattern', () => {
  it('matches TypeScript and TSX, and neither a declaration file nor JavaScript', { meta: { steps: 0 } }, () => {
    expect(['a.ts', 'a.tsx', 'a.d.ts', 'a.js'].map((path) => sourcePattern.test(path))).toEqual([true, true, false, false])
  })
})

describe('ungatedPattern', () => {
  it('matches a file in an edges or fixtures folder, which the project tests by integration instead', { meta: { steps: 0 } }, () => {
    expect(['src/record/edges/store.ts', 'fixtures/planted/a.ts'].map((path) => ungatedPattern.test(path))).toEqual([true, true])
  })

  it('matches the counters and runner, which load natively and never run instrumented', { meta: { steps: 0 } }, () => {
    expect(['src/judge/counters.ts', 'src/judge/runner.ts'].map((path) => ungatedPattern.test(path))).toEqual([true, true])
  })

  it('leaves a source whose name only contains a folder name, or another judge module', { meta: { steps: 0 } }, () => {
    expect(['src/edgesOf.ts', 'src/judge/plugin.ts', 'src/judge/counters.test.ts'].map((path) => ungatedPattern.test(path))).toEqual([false, false, false])
  })
})

describe('toolSourcesIn', () => {
  it('hashes the sources record and judge reach by import, and no reporting source they never load', { meta: { steps: 0 } }, () => {
    // Arrange
    const root = mkdtempSync(join(tmpdir(), 'crush-tool-'))
    mkdirSync(join(root, 'judge/edges'), { recursive: true })
    const files: [string, string][] = [
      ['judge/edges/plugin.ts', "import { a } from '../../a.ts'"],
      ['judge/runner.ts', "export { b } from '../b.ts'"],
      ['a.ts', ''],
      ['b.ts', ''],
      ['report.ts', "import { a } from './a.ts'"],
    ]
    for (const [name, text] of files) writeFileSync(join(root, name), text)

    // Act
    const found = toolSourcesIn(root)

    // Assert
    rmSync(root, { recursive: true, force: true })
    expect(found).toEqual(['a.ts', 'b.ts', 'judge/edges/plugin.ts', 'judge/runner.ts'])
  })
})

describe('relativeImportPattern', () => {
  it('matches a relative import or re-export of a TypeScript file, never a package', { meta: { steps: 0 } }, () => {
    // Arrange
    const lines = ["import { a } from './a.ts'", "export { b } from '../b.tsx'", "import { z } from 'zod'", "import type { C } from './c.ts'"]

    // Act
    const specifiers = lines.flatMap((line) => [...line.matchAll(relativeImportPattern)].map(([, specifier]) => specifier))

    // Assert
    expect(specifiers).toEqual(['./a.ts', '../b.tsx', './c.ts'])
  })
  it("matches a relative import of a JavaScript file, as crush's built copy writes them", { meta: { steps: 0 } }, () => {
    expect([..."import { a } from './a.js'".matchAll(relativeImportPattern)].map(([, specifier]) => specifier)).toEqual(['./a.js'])
  })
})

describe('sourcesIn', () => {
  it('treats former companion filenames as ordinary TypeScript', { meta: { steps: 202 } }, async () => {
    const root = mkdtempSync(join(tmpdir(), 'crush-sources-'))
    mkdirSync(join(root, 'fixtures'))
    writeFileSync(join(root, 'a.ts'), '')
    writeFileSync(join(root, 'a.justify.ts'), '')
    writeFileSync(join(root, 'fixtures/a.justify.ts'), '')
    const planned = sourcesIn(root, root, false)
    const traced = leavesUninstrumented('fixtures/a.justify.ts')
    const paths = reachPathsOf(root, false, new Set())
    const texts = await readJudgeSources(root, paths.sources)
    const hashes = new Map([...texts].map(([path, source]) => [path, hashOf(source)]))
    const { facts } = dataOf(await projectResolverOf({ root, paths, texts, hashes, resolveImport: async () => null, scanned: new Map(), cache: reachCacheOf() }))
    rmSync(root, { recursive: true, force: true })
    expect({ planned, traced, reached: facts.map(({ symbols }) => symbols.path) }).toEqual({ planned: ['a.justify.ts', 'a.ts'], traced: true, reached: ['a.justify.ts', 'a.ts', 'fixtures/a.justify.ts'] })
  })

  it("plans a project's own sources, never a tool's config file such as vite.config.ts", { meta: { steps: 0 } }, () => {
    const root = mkdtempSync(join(tmpdir(), 'crush-sources-'))
    mkdirSync(join(root, 'src'))
    for (const name of ['vite.config.ts', 'vitest.config.ts', 'src/a.ts', 'src/drizzle.config.ts']) writeFileSync(join(root, name), '')
    const found = sourcesIn(root, root, false)
    rmSync(root, { recursive: true, force: true })
    expect(found).toEqual(['src/a.ts'])
  })

  it("plans no source of a git submodule or nested repository, which its own repo tests, though the project's root is a repo too", () => {
    const root = mkdtempSync(join(tmpdir(), 'crush-sources-'))
    for (const folder of ['.git', 'src', 'vendor/lib', 'nested/.git']) mkdirSync(join(root, folder), { recursive: true })
    for (const name of ['src/a.ts', 'vendor/lib/b.ts', 'nested/c.ts']) writeFileSync(join(root, name), '')
    writeFileSync(join(root, 'vendor/lib/.git'), 'gitdir: ../../.git/modules/lib')
    const found = sourcesIn(root, root, false)
    rmSync(root, { recursive: true, force: true })
    expect(found).toEqual(['src/a.ts'])
  })

  const sourcesWith = (jsx: boolean): string[] => {
    const root = mkdtempSync(join(tmpdir(), 'crush-sources-'))
    for (const name of ['a.ts', 'b.tsx', 'c.jsx', 'b.test.tsx']) writeFileSync(join(root, name), '')
    const found = sourcesIn(root, root, jsx)
    rmSync(root, { recursive: true, force: true })
    return found
  }

  it('leaves JSX and TSX sources out of planning by default', { meta: { steps: 0 } }, () => {
    expect(sourcesWith(false)).toEqual(['a.ts'])
  })

  it('plans TSX sources beside TypeScript ones when asked to, never plain JavaScript', { meta: { steps: 0 } }, () => {
    expect(sourcesWith(true)).toEqual(['a.ts', 'b.tsx'])
  })
})

describe('configFilePattern', () => {
  it("matches a tool's config file by its name, never a source that only mentions config", { meta: { steps: 0 } }, () => {
    expect(['vite.config.ts', 'src/drizzle.config.ts', 'src/config.ts', 'src/configs.ts'].map((path) => configFilePattern.test(path))).toEqual([true, true, false, false])
  })
})

describe('planKeyOf', () => {
  it('moves when the instrumented code does, though every source keeps its text', { meta: { steps: 0 } }, () => {
    // Arrange
    const plan = { path: 'src/a.ts', hash: 'h', points: [], switches: [], crushes: [] }
    const builtBy = (counters: string): Parameters<typeof planKeyOf>[0] => new Map([['src/a.ts', { code: `import { __t } from ${JSON.stringify(counters)};`, plan }]])

    // Act
    const keys = [planKeyOf(builtBy('/one/counters.ts')), planKeyOf(builtBy('/two/counters.ts'))]

    // Assert
    expect(keys[0]).not.toBe(keys[1])
  })
})

describe('command projects', () => {
  const options = { root: '/p', include: ['**/*.test.ts'], entries: [] }
  const pluginOptions = { ...options, name: 'fuzz', coordinator: '/c/coordinator.test.ts', metaKey: 'explores' }

  it('asks step questions unless disabled', { meta: { steps: 0 } }, () => {
    const defaults: unknown = Reflect.get(Object(questionsProject(options).test.provide), stepsProvideKey)
    const disabled: unknown = Reflect.get(Object(questionsProject({ ...options, steps: false }).test.provide), stepsProvideKey)
    expect([defaults, disabled]).toEqual([true, false])
  })

  it('sets up each command as one project with its own settings', { meta: { steps: 0 } }, () => {
    const record = recordProject(options)
    const judge = judgeProject(options)
    const plugin = pluginProject(pluginOptions)
    const questions = questionsProject({ ...options, removableTests: 'all' })
    expect([record.test.name, judge.test.name, plugin.test.name, questions.test.name]).toEqual(['record', 'judge', 'fuzz', 'questions'])
    expect(questions.test.provide).toEqual({ [rootProvideKey]: '/p', [removableTestsProvideKey]: 'all', [stepsProvideKey]: true })
  })

  it('runs every command with the same pool, isolation and workers', { meta: { steps: 0 } }, () => {
    const projects = [recordProject(options), judgeProject(options), pluginProject(pluginOptions), questionsProject(options)]
    const limits = projects.map(({ test }) => [test.pool, test.isolate, test.maxWorkers])
    expect(new Set(limits.map((each) => JSON.stringify(each))).size).toBe(1)
  })

  it("excludes nothing from the judge beyond its coordinators, which sit under the project's node_modules once crush is installed", { meta: { steps: 0 } }, () => {
    expect(judgeProject(options).test.exclude).toEqual([])
  })

  it("passes the removable test setting and the plugin's meta key to its project", { meta: { steps: 0 } }, () => {
    const plugin = pluginProject({ ...pluginOptions, removableTests: 'all' })
    const provided = [removableTestsProvideKey, pluginMetaKeyProvideKey].map((key): unknown => Reflect.get(Object(plugin.test.provide), key))
    expect(provided).toEqual(['all', 'explores'])
  })
})

describe('leavesUninstrumented', () => {
  it('names a project source in an edges or fixtures folder, where no step counts', { meta: { steps: 0 } }, () => {
    expect(['src/record/edges/store.ts', 'fixtures/planted/a.ts'].map(leavesUninstrumented)).toEqual([true, true])
  })

  it('leaves out a source crush instruments, a test, a declaration, a dependency and a file outside the project', { meta: { steps: 0 } }, () => {
    expect(['src/a.ts', 'src/edges/a.test.ts', 'src/edges/a.d.ts', 'node_modules/x/edges/a.ts', '../other/edges/a.ts'].map(leavesUninstrumented)).toEqual([false, false, false, false, false])
  })
})

describe('markedOutside', () => {
  it('keeps every line and column of the file it marks, a hashbang line included', { meta: { steps: 0 } }, () => {
    const source = '#!/usr/bin/env node\nexport const echo = (value: number): number => value // last'
    expect(markedOutside(source, 'src/edges/io.ts', '/c/counters.ts').startsWith(`${source}\n`)).toBe(true)
  })

  it('marks the file loaded through the counters it is handed', { meta: { steps: 0 } }, () => {
    expect(markedOutside('', 'src/edges/io.ts', '/c/counters.ts')).toBe('\nimport { __u } from "/c/counters.ts";__u("src/edges/io.ts");')
  })
})
