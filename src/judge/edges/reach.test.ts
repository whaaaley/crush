import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createServer } from 'vite-plus'
import { describe, expect, it } from 'vite-plus/test'
import { scanOf } from '../../graph/symbols/file.testing.ts'
import { getReachNodes } from '../../record/edges/reach.db.ts'
import { memoryPath, openRecord } from '../../record/edges/record.db.ts'
import { hashOf } from '../../record/record.operations.ts'
import { readJudgeSources } from './judge.fs.ts'
import { parsedOf } from '../../utils/ast.testing.ts'
import {
  cachedImportsOf,
  componentFilePattern,
  componentImportPattern,
  configFilePattern,
  jsxFilePattern,
  projectFilePattern,
  projectResolverOf,
  type ReachCache,
  reachCacheOf,
  reachPathsOf,
  resolvedIdSuffixPattern,
  type ReachedInput,
  type Scanned,
  setReached,
  testRootPattern,
} from './reach.ts'
import { dataOf } from '../../utils/safe.testing.ts'

// Crush hands the graph a real root, and macOS keeps its temp folder behind a symlink.
const folder = realpathSync(tmpdir())

it('splits a resolved ID at its first query or fragment', { meta: { steps: 0 } }, () => {
  expect(['/src/a.ts?raw#part', '/src/b.ts#part?raw', '/src/c.ts'].map((id) => id.split(resolvedIdSuffixPattern, 1))).toEqual([['/src/a.ts'], ['/src/b.ts'], ['/src/c.ts']])
})

it('keeps each importer’s resolution until the cache is cleared', { meta: { steps: 0 } }, async () => {
  let target = '/project/first.ts'
  const imports = cachedImportsOf((_, importer) => Promise.resolve(importer === '/project/entry.ts' ? { id: target } : null))
  expect(await imports.resolve('./target', '/project/entry.ts')).toEqual({ id: target })
  target = '/project/second.ts'
  expect(await imports.resolve('./target', '/project/entry.ts')).toEqual({ id: '/project/first.ts' })
  expect(await imports.resolve('./target', '/project/other.ts')).toBeNull()
  imports.clear()
  expect(await imports.resolve('./target', '/project/entry.ts')).toEqual({ id: target })
})

describe('projectFilePattern', () => {
  it('matches TypeScript of every flavour, never a declaration file', { meta: { steps: 0 } }, () => {
    expect(['a.ts', 'a.tsx', 'a.mts', 'a.cts', 'a.d.ts', 'a.d.mts', 'a.js'].map((path) => projectFilePattern.test(path))).toEqual([true, true, true, true, false, false, false])
  })
})

describe('testRootPattern', () => {
  it('matches a test or spec file, a type test and a testing helper included', { meta: { steps: 0 } }, () => {
    expect(['a.test.ts', 'a.spec.tsx', 'a.test-d.ts', 'a.testing.ts', 'a.ts'].map((path) => testRootPattern.test(path))).toEqual([true, true, true, true, false])
  })
})

describe('configFilePattern', () => {
  it("matches a tool's config file by its name", { meta: { steps: 0 } }, () => {
    expect(['vite.config.ts', 'src/a.config.mts', 'config.ts'].map((path) => configFilePattern.test(path))).toEqual([true, true, false])
  })
})

describe('componentFilePattern', () => {
  it('matches a Vue, Svelte or Astro component', { meta: { steps: 0 } }, () => {
    expect(['a.vue', 'a.svelte', 'a.astro', 'a.ts'].map((path) => componentFilePattern.test(path))).toEqual([true, true, true, false])
  })
})

describe('componentImportPattern', () => {
  it('finds the specifiers a component script imports, statically, for its effect or dynamically', { meta: { steps: 0 } }, () => {
    const script = "import A from './a.ts'\nimport './b.ts'\nconst c = import('./c.ts')"
    expect([...script.matchAll(componentImportPattern)].map(([, , specifier]) => specifier)).toEqual(['./a.ts', './b.ts', './c.ts'])
  })
})

describe('jsxFilePattern', () => {
  it('matches a JSX or TSX file and nothing else', { meta: { steps: 0 } }, () => {
    expect(['a.jsx', 'a.tsx', 'a.ts', 'a.js'].map((path) => jsxFilePattern.test(path))).toEqual([true, true, false, false])
  })
})

type ReachedInTest = Omit<ReachedInput, 'resolver' | 'cache' | 'testFiles'> & { jsx?: boolean; scanned?: Scanned; cache?: ReachCache; testFiles?: ReadonlySet<string> }

const reachedIn = async ({ root, record, entries, jsx = false, scanned = new Map(), cache = reachCacheOf(), testFiles = new Set() }: ReachedInTest): Promise<void> => {
  const server = await createServer({ root, configFile: false, server: { watch: null, ws: false, middlewareMode: true }, resolve: { tsconfigPaths: true } })
  try {
    const paths = reachPathsOf(root, jsx, testFiles)
    const texts = await readJudgeSources(root, [...paths.sources, ...paths.components])
    const hashes = new Map([...texts].map(([path, text]) => [path, hashOf(text)]))
    const resolved = await projectResolverOf({
      root,
      paths,
      texts,
      hashes,
      scanned,
      cache,
      resolveImport: (id, importer) => server.pluginContainer.resolveId(id, importer, { ssr: true }),
    })
    setReached({ root, record, entries, resolver: dataOf(resolved), cache, testFiles })
  } finally {
    await server.close()
  }
}

describe('setReached', () => {
  it('roots selected hidden tests and gives excluded tests no root', { meta: { steps: 1129 } }, async () => {
    const root = mkdtempSync(join(folder, 'crush-reach-'))
    const hidden = '.fixtures/chosen.case.ts'
    try {
      mkdirSync(join(root, '.fixtures'))
      writeFileSync(join(root, hidden), "import '../selected.ts'")
      writeFileSync(join(root, 'excluded.test.ts'), "import './excluded.ts'")
      writeFileSync(join(root, 'selected.ts'), '')
      writeFileSync(join(root, 'excluded.ts'), '')
      using record = openRecord(memoryPath)
      await reachedIn({ root, record, entries: [], testFiles: new Set([hidden]) })

      const files = getReachNodes(record).filter(({ kind }) => kind === 'file')
      const asks = new Map(files.map(({ file, ask }) => [file, ask]))
      expect([asks.get(hidden), asks.get('selected.ts'), asks.get('excluded.test.ts'), asks.get('excluded.ts')]).toEqual(['none', 'tests', 'remove', 'none'])
    } finally {
      rmSync(root, { recursive: true })
    }
  })

  const askedWith = async (jsx: boolean): Promise<string[]> => {
    const root = mkdtempSync(join(folder, 'crush-reach-'))
    mkdirSync(join(root, 'src'))
    writeFileSync(join(root, 'src', 'App.tsx'), "import { used } from './used.ts'\nexport const App = () => used")
    writeFileSync(join(root, 'src', 'used.ts'), 'export const used = 1')
    const record = openRecord(memoryPath)
    await reachedIn({ root, record, entries: [], jsx })
    const nodes = getReachNodes(record)
    rmSync(root, { recursive: true, force: true })
    return nodes.filter(({ ask }) => ask !== 'none').map(({ key }) => key)
  }

  it('leaves a TSX file out by default, counting what it imports as reached', { meta: { steps: 806 } }, async () => {
    expect(await askedWith(false)).toEqual([])
  })

  it('maps a TSX file when asked to, so one nothing imports is asked about first, before what it still names', { meta: { steps: 2127 } }, async () => {
    expect(await askedWith(true)).toEqual(['["file","src/App.tsx"]'])
  })

  it('follows a commented tsconfig, its extends, a nested package import and a component import, and records an unparsed file', { meta: { steps: 4672 } }, async () => {
    // Arrange
    const root = mkdtempSync(join(folder, 'crush-reach-'))
    const write = (path: string, text: string): void => {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), text)
    }
    write('tsconfig.base.json', '{ "compilerOptions": { "paths": { "@/*": ["./src/*"], }, }, }')
    write('tsconfig.json', '{\n  // shared paths\n  "extends": "./tsconfig.base.json",\n}')
    write('packages/p/package.json', '{ "imports": { "#inner": ["./inner.ts"] } }')
    write('src/main.ts', "import { a } from '@/a.ts'\na()")
    write('src/a.ts', 'export const a = () => 1')
    write('packages/p/use.ts', "import { inner } from '#inner'\ninner()")
    write('packages/p/inner.ts', 'export const inner = () => 1')
    write('src/App.vue', '<script setup lang="ts">\nimport { shown } from \'./shown.ts\'\n</script>')
    write('src/shown.ts', 'export const shown = 1')
    write('src/broken.ts', 'export const = ')

    // Act
    const record = openRecord(memoryPath)
    await reachedIn({ root, record, entries: ['src/main.ts', 'packages/p/use.ts'] })
    const nodes = getReachNodes(record)
    rmSync(root, { recursive: true, force: true })

    // Assert
    expect([nodes.filter(({ ask }) => ask !== 'none').map(({ key }) => key), nodes.filter(({ parsed }) => !parsed).map(({ key }) => key)]).toEqual([[], ['["file","src/broken.ts"]', '["namespace","src/broken.ts"]']])
  })

  // A project in a fresh folder, its files written from paths to texts, and what the graph asks once built.
  const projectOf = (files: Record<string, string>): { root: string; write: (path: string, text: string) => void; asked: (input?: Partial<ReachedInTest>) => Promise<string[]> } => {
    const root = mkdtempSync(join(folder, 'crush-reach-'))
    const write = (path: string, text: string): void => {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), text)
    }
    for (const [path, text] of Object.entries(files)) write(path, text)
    const record = openRecord(memoryPath)
    const asked = async (input: Partial<ReachedInTest> = {}): Promise<string[]> => {
      await reachedIn({ root, record, entries: ['src/main.ts'], ...input })
      return getReachNodes(record)
        .filter(({ ask }) => ask !== 'none')
        .map(({ key }) => key)
    }
    return { root, write, asked }
  }

  it('rereads a file whose text changed since its facts were kept', { meta: { steps: 1374 } }, async () => {
    // Arrange
    const { root, write, asked } = projectOf({ 'src/main.ts': "import './a.ts'", 'src/a.ts': '', 'src/b.ts': '' })
    const cache = reachCacheOf()
    await asked({ cache })
    write('src/main.ts', "import './b.ts'")

    // Act
    const after = await asked({ cache })
    rmSync(root, { recursive: true, force: true })

    // Assert
    expect(after).toEqual(['["file","src/a.ts"]'])
  })

  it('refreshes a cached import after an inherited paths configuration changes', { meta: { steps: 1123 } }, async () => {
    const { root, write, asked } = projectOf({
      'tsconfig.json': '{ "extends": "./tsconfig.base.json" }',
      'tsconfig.base.json': '{ "compilerOptions": { "paths": { "@value": ["./src/a.ts"] } } }',
      'src/main.ts': "import '@value'",
      'src/a.ts': '',
      'src/b.ts': '',
    })
    const cache = reachCacheOf()
    try {
      const before = await asked({ cache })
      write('tsconfig.base.json', '{ "compilerOptions": { "paths": { "@value": ["./src/b.ts"] } } }')
      const after = await asked({ cache })
      expect([before, after]).toEqual([['["file","src/b.ts"]'], ['["file","src/a.ts"]']])
    } finally {
      rmSync(root, { recursive: true })
    }
  })

  it("reuses the plan step's scan of a planned source rather than parsing it again", { meta: { steps: 553 } }, async () => {
    // Arrange
    const { root, asked } = projectOf({ 'src/main.ts': 'export const = ', 'src/a.ts': '' })
    const source = "import './a.ts'"
    const parsed = parsedOf(source, 'src/main.ts')
    const scanned = new Map([['src/main.ts', scanOf(parsed)]])

    // Act
    const found = await asked({ scanned })
    rmSync(root, { recursive: true, force: true })

    // Assert
    expect(found).toEqual([])
    expect([...scanned.keys()]).toEqual(['src/main.ts'])
  })

  it("resolves a path through the nearest tsconfig, never the root's", { meta: { steps: 1083 } }, async () => {
    const { root, asked } = projectOf({
      'tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
      'pkg/tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./lib/*"] } } }',
      'src/main.ts': "import '../pkg/use.ts'",
      'pkg/use.ts': "import '@/a.ts'",
      'pkg/lib/a.ts': '',
      'src/a.ts': '',
    })
    const found = await asked()
    rmSync(root, { recursive: true, force: true })
    expect(found).toEqual(['["file","src/a.ts"]'])
  })

  it("reaches what a tool's config file imports, since the tool loads it by name", { meta: { steps: 731 } }, async () => {
    const { root, asked } = projectOf({ 'vite.config.ts': "import './src/plugin.ts'", 'src/main.ts': '', 'src/plugin.ts': '' })
    const found = await asked()
    rmSync(root, { recursive: true, force: true })
    expect(found).toEqual([])
  })
})
