import { dirname, join, relative, resolve } from 'node:path'
import { z } from 'zod'
import { type MutationSettings, mutationSettingsInput, type PlanFileInput, type PlanTestInput } from '../../instrument/instrument.schema.ts'
import { planFileOf, planTestOf } from '../../instrument/instrument.operations.ts'
import { fileWalkOf } from '../../graph/symbols/file.ts'
import { clearWorking, getWorking, markWorking, unmarkWorking } from '../../record/edges/markers.db.ts'
import { getJudged } from '../../record/edges/parts.db.ts'
import { setRecordedState } from '../../record/edges/judged-state.db.ts'
import { clearPasses } from '../../record/edges/passes.db.ts'
import { clearGoneTestFiles } from '../../record/edges/parts.edges.ts'
import { getPlan, getPlanCodesNullable, setPlan, setPlanCodes } from '../../record/edges/plan.db.ts'
import { type Record as CrushRecord, type MeasureWrite, measureWritesOf, openCurrentRecord, openRecord, recordVersion } from '../../record/edges/record.db.ts'
import { hashOf, planCacheKeyOf, rulesKeyOf } from '../../record/record.operations.ts'
import { type Parsed, parse } from '../../utils/ast.ts'
import { type CrushError, failed } from '../../utils/errors.ts'
import { entryAt } from '../../utils/lookup.ts'
import type { Safe } from '../../utils/safe.ts'
import type { RemovableTests } from '../judge.schema.ts'
import { clearRefusal, pathsIn, readJudgeSource, readJudgeSourceNullable, readJudgeSources } from './judge.fs.ts'
import { cachedImportsOf, jsxFilePattern, projectResolverOf, type ReachCache, reachCacheOf, reachPathsOf, type ResolveImport, type ReachScan, setReached } from './reach.ts'
import { type ForkPlugin, forkPluginsInput } from '../../forks/forks.schema.ts'
import { type PlanSpeed, planSpeedKey } from './speed.ts'
import {
  exploreLimitsProvideKey,
  explorePathsProvideKey,
  pluginMetaKeyProvideKey,
  exploreSeedProvideKey,
  judgeFilesProvideKey,
  judgeCoordinators,
  judgeRedundantProvideKey,
  judgeRelatedProvideKey,
  questionsRelatedProvideKey,
  judgeShardsProvideKey,
  ownExtension,
  phaseProvideKey,
  recordTestFilesProvideKey,
  recordPathOf,
  removableTestsProvideKey,
  rootProvideKey,
  rulesProvideKey,
  stepsProvideKey,
  vitestProvideKey,
} from './vitest.ts'
import { exploreLimitsInput, type ExploreLimits } from '../../explore/limits.operations.ts'
import { clearExploreRuns } from '../../explore/edges/explore.db.ts'
import type { ProvidedContext } from 'vite-plus/test'
import { markedExploreOf, missingVitestOf, staleExploreOf } from '../refusals.ts'

// The judge folder, holding the counters, the runner and crush's merge and report tests.
const judgeFolder = join(import.meta.dirname, '..')
const countersPath = join(judgeFolder, `counters${ownExtension}`)
const runnerPath = join(judgeFolder, `runner${ownExtension}`)
const reportTest = `report.test${ownExtension}`
const stressesTest = `stresses.test${ownExtension}`
const exploreTest = `explore.test${ownExtension}`
const commandTests = [...judgeCoordinators, reportTest, stressesTest, exploreTest].map((name) => join(judgeFolder, name))

// Matches crush's counters and runner, which Vitest must load natively rather than through Vite: the counters so each test file's run and its runner share one copy, the runner so what it imports is never instrumented, even when crush checks itself.
export const nativePattern = /\/judge\/(counters|runner)\.[jt]s$/

// Matches a source crush never gates: one in an edges or fixtures folder, which the project tests by integration, or one that loads natively and never runs instrumented.
export const ungatedPattern = new RegExp(`(^|/)(edges|fixtures)/|${nativePattern.source}`)

// Matches a test file, a parity run file included, which supplies the checks and is never instrumented.
export const testFilePattern = /\.(test|spec|parity)\.tsx?$/

// Matches a source crush instruments: TypeScript of the project's own, never a declaration file.
export const sourcePattern = /^(?!.*\.d\.ts$).*\.tsx?$/

// Matches a tool's config file, as `vite.config.ts`, which the tool loads itself and no test runs, so crush never plans it.
export const configFilePattern = /(^|\/)[^/]+\.config\.tsx?$/

// Whether a project file is one crush loads but never instruments, an edges or fixtures source, where no step counts.
export const leavesUninstrumented = (path: string): boolean => !path.startsWith('../') && !path.split('/').includes('node_modules') && sourcePattern.test(path) && !testFilePattern.test(path) && ungatedPattern.test(path)

// An uninstrumented file marked loaded by a line after its last, since imports hoist, so every line and column above stays where a trace names it.
export const markedOutside = (source: string, path: string, counters: string): string => `${source}\nimport { __u } from ${JSON.stringify(counters)};__u(${JSON.stringify(path)});`

// Every source crush plans, `.jsx` and `.tsx` only when the project asks for them.
export const sourcesIn = (root: string, folder: string, jsx: boolean): string[] => {
  return pathsIn(root, folder, (at) => sourcePattern.test(at) && !testFilePattern.test(at) && !ungatedPattern.test(at) && !configFilePattern.test(at) && (jsx || !jsxFilePattern.test(at)))
}

// Every project source's and test file's instrumented code and plan, numbered in path order, so one project always gets one plan whatever order Vitest loads its files in.
type Planned = { byPath: Map<string, { code: string; plan: { hash: string } }>; hash: string; cached: boolean }

// What a cached transform rests on: every source's instrumented code, which holds its text, its plan's counter numbers and the counters module it imports, so a change to crush's instrumenter, its version or its tree serves no stale code.
export const planKeyOf = (byPath: Planned['byPath']): string => hashOf(JSON.stringify([...byPath].map(([path, { code }]) => [path, code])))

// What the plan step hands the whole-project graph beside each source's scan and the record, with the settings its cached code is keyed by.
type ReachSetup = { entries: string[]; jsx: boolean; resolveImport: ResolveImport; cache: ReachCache; plugins: readonly ForkPlugin[]; steps: boolean; mutation: MutationSettings }

// Matches the relative specifier of a static import or re-export, as `from './x.ts'`, or `from './x.js'` in crush's built copy.
export const relativeImportPattern = /from '(\.{1,2}\/[^']+\.(?:tsx?|js))'/g

// The files record and judge load first: the plugin, the runner and counters, and the coordinators that judge.
const judgingEntries = ['judge/edges/plugin', 'judge/runner', 'judge/counters'].map((name) => `${name}${ownExtension}`).concat(judgeCoordinators.map((name) => `judge/${name}`))

// Every source the judging entries reach by import, so an edit to reporting code a verdict never reads leaves every basis standing.
export const toolSourcesIn = (folder: string): string[] => {
  const reached = new Set<string>()
  const pending = [...judgingEntries]
  for (let path = pending.pop(); path !== undefined; path = pending.pop()) {
    if (reached.has(path)) continue
    const source = readJudgeSourceNullable(folder, path)
    if (source === null) continue
    reached.add(path)
    for (const [, specifier = ''] of source.matchAll(relativeImportPattern)) pending.push(relative(folder, resolve(folder, dirname(path), specifier)).replaceAll('\\', '/'))
  }

  return [...reached].toSorted()
}

// The code crush plans and judges with, its own sources' text, read once a process, so a cached plan or a reused verdict never outlives a change to crush itself.
const crushSrc = join(judgeFolder, '..')
let toolHash = ''

// A verdict rests on the tool's content alone, its paths from crush's own folder, so a checkout moved elsewhere keeps every basis a justification names.
export const toolHashIn = (folder: string): string => hashOf(JSON.stringify(toolSourcesIn(folder).map((path) => `${path}:${hashOf(readJudgeSource(folder, path))}`)))

export const toolHashOf = (): string => {
  toolHash ||= toolHashIn(crushSrc)
  return toolHash
}

// An explore serves the code its record was planned with and writes no row the record owns, so a source edited since refuses it, naming the record that catches it up.
// An explore reads what the record's tests passed and threw, so it refuses a record made from other sources than these: a planned one, or any file a test file loaded, an edges file its sources import among them.
const exploredPlanOf = (root: string, record: CrushRecord, kept: { path: string; hash: string; code: string }[] | null, fileHashes: ReadonlyMap<string, string>): Safe<Planned, CrushError> => {
  const isChanged = ({ path, hash }: { path: string; hash: string }): boolean => {
    const known = fileHashes.get(path)
    if (known !== undefined) return known !== hash
    const source = readJudgeSourceNullable(root, path)
    return source === null || hashOf(source) !== hash
  }
  const parts = getJudged(record, { withHits: false })
  const readFiles = parts.flatMap(({ file, hash, reads }) => reads.concat({ path: file, hash }))
  const changedReads = readFiles.filter(isChanged).map(({ path }) => path)
  if (!kept || changedReads.length) {
    const changedPlanned = getPlan(record).files.flatMap((file) => (isChanged(file) ? [file.path] : []))
    const changed = [...new Set([...changedPlanned, ...changedReads])]
    const named = changed.length ? changed.join(' ') : '<paths>'
    return failed(staleExploreOf(named))
  }

  const served = new Map(kept.map(({ path, hash, code }) => [path, { code, plan: { hash } }]))
  return { data: { byPath: served, hash: planKeyOf(served), cached: true }, error: null }
}

const plannedOf = async (root: string, record: CrushRecord, reach: ReachSetup, write: MeasureWrite, explore: boolean, testFiles: ReadonlySet<string>): Promise<Safe<Planned, CrushError>> => {
  const byPath = new Map<string, { code: string; plan: PlanFileInput }>()
  let pointBase = 0
  let siteBase = 0
  let unitBase = 0
  const sourcePaths = sourcesIn(root, root, reach.jsx).filter((path) => !testFiles.has(path))
  const reachPaths = reachPathsOf(root, reach.jsx, testFiles)
  const snapshot = await readJudgeSources(root, [...sourcePaths, ...testFiles, ...reachPaths.sources, ...reachPaths.components])
  const fileHashes = new Map([...snapshot].map(([path, source]) => [path, hashOf(source)]))
  const hashAt = (path: string): string => entryAt(fileHashes, path, 'the planning file hash')
  const textOf = (path: string): { path: string; source: string } => ({ path, source: entryAt(snapshot, path, 'the planning file') })
  const texts = sourcePaths.map(textOf)
  const testTexts = [...testFiles].map(textOf)
  // An unchanged project serves the code its last plan kept, planning nothing; the plan itself is still the one that plan stored.
  const settings = { entries: reach.entries, jsx: reach.jsx, steps: reach.steps, mutation: reach.mutation, tests: [...testFiles] }
  const files = [...texts, ...testTexts].map(({ path }) => ({ path, hash: hashAt(path) }))
  const scanned = new Map<string, ReachScan>()
  const resolve = (): ReturnType<typeof projectResolverOf> => projectResolverOf({ root, paths: reachPaths, texts: snapshot, hashes: fileHashes, resolveImport: reach.resolveImport, cache: reach.cache, scanned })
  const { data: resolver, error: unresolved } = reach.plugins.length ? await resolve() : { data: null, error: null }
  if (unresolved) return { data: null, error: unresolved }
  const plugins = hashOf(JSON.stringify(resolver ? [reach.plugins, resolver.basis] : reach.plugins))
  const cacheKey = planCacheKeyOf({ files, settings, plugins, tool: `${toolHashOf()}|${countersPath}` })
  const kept = getPlanCodesNullable(record, cacheKey)
  if (explore) return exploredPlanOf(root, record, kept, fileHashes)
  const reached = async (): Promise<CrushError | null> => {
    const { data, error } = resolver ? { data: resolver, error: null } : await resolve()
    if (error) return error
    setReached({ root, record, resolver: data, entries: reach.entries, cache: reach.cache, testFiles, write })
    return null
  }
  if (kept) {
    const error = await reached()
    if (error) return { data: null, error }
    const served = new Map(kept.map(({ path, hash, code }) => [path, { code, plan: { hash } }]))
    return { data: { byPath: served, hash: planKeyOf(served), cached: true }, error: null }
  }

  const forkPlugins = { plugins: reach.plugins, resolve: resolver?.resolve ?? ((): null => null) }
  const sources: { path: string; source: string; parsed: Parsed }[] = []
  for (const { path, source } of texts) {
    const scan = resolver?.scanned.get(path)
    const { data: parsed, error } = scan ? { data: scan.parsed, error: null } : parse(source, path)
    if (error) return { data: null, error }
    sources.push({ path, source, parsed })
  }

  const project = new Map(sources.map(({ path, parsed }) => [path, parsed.program]))
  for (const { path, source, parsed } of sources) {
    // The plan's walk of the file also collects what the graph reads of it, so the graph walks no file again.
    const { walked, listener } = fileWalkOf(path)
    const { data: file, error } = planFileOf({ path, hash: hashAt(path), source, parsed, project, forkPlugins, mutation: reach.mutation, pointBase, siteBase, unitBase, counters: countersPath, listeners: [listener] })
    if (error) return { data: null, error }
    const { code, plan, cfg } = file
    scanned.set(path, { parsed, references: cfg.paths.references, definitions: cfg.paths.definitions, parameters: cfg.paths.parameters, unresolved: cfg.paths.unresolved, walked })
    pointBase += plan.points.length
    siteBase += plan.switches.length
    unitBase += plan.units.length
    byPath.set(path, { code, plan })
  }

  const planned = [...byPath.values()].map(({ plan }) => plan)
  // Each test file is marked but never mutated, so a verdict rests on the test bodies its file's run entered rather than on the whole file.
  const tests: { code: string; plan: PlanTestInput }[] = []
  for (const { path, source } of testTexts) {
    const scan = resolver?.scanned.get(path)
    const { data: parsed, error } = scan ? { data: scan.parsed, error: null } : parse(source, path)
    if (error) return { data: null, error }
    const { walked, listener } = fileWalkOf(path)
    const { data: test, error: broken } = planTestOf({ path, hash: hashAt(path), source, parsed, unitBase, counters: countersPath, listeners: [listener] })
    if (broken) return { data: null, error: broken }
    scanned.set(path, { parsed, references: test.paths.references, definitions: test.paths.definitions, parameters: test.paths.parameters, unresolved: test.paths.unresolved, walked })
    unitBase += test.plan.units.length
    tests.push(test)
  }

  const error = await reached()
  if (error) return { data: null, error }
  const testPlans = tests.map(({ plan }) => plan)
  write(() => setPlan(record, planned, testPlans))

  const served = new Map<string, { code: string; plan: { hash: string } }>([...byPath, ...tests.map(({ code, plan }) => [plan.path, { code, plan }] as const)])
  const codes = [...served].map(([path, { code, plan }]) => ({ path, hash: plan.hash, code }))
  write(() => setPlanCodes(record, cacheKey, codes))
  return { data: { byPath: served, hash: planKeyOf(served), cached: false }, error: null }
}

type PluginContainer = { resolveId: (id: string, importer: string, options: { ssr: boolean }) => Promise<{ id: string } | null> }

type VitestContext = {
  vitest: { config: { related?: string[]; sequence: { seed: number } }; onClose: (work: () => Promise<void>) => void; state: { getFiles: () => { filepath: string }[] } }
  project: {
    config: { root: string; maxWorkers: number; provide: { [phaseProvideKey]?: string } }
    globFiles: (include: string[], exclude: string[], root: string) => Promise<string[]>
    provide: <Key extends keyof ProvidedContext>(key: Key, value: ProvidedContext[Key]) => void
    vite: { pluginContainer: PluginContainer }
  }
  defineCacheKeyGenerator?: (generate: () => string) => void
}

type VitestPlugin = { name: string; enforce: 'pre'; configureVitest: (context: VitestContext) => Promise<void>; resolveId: (source: string, importer?: string) => string | null }

type ResolvedConfig = { mode: string }

type Transformed = { code: string; map: null } | null

type CrushPlugin = {
  name: string
  enforce: 'pre'
  config: () => { test: { server: { deps: { external: RegExp[] } } } }
  configResolved: (config: ResolvedConfig) => void
  watchChange: () => void
  configureVitest: (context: VitestContext) => Promise<void>
  transform: (source: string, id: string) => Promise<Transformed>
}

type CrushProject = { plugins: object[]; test: { name: string; [setting: string]: unknown } }

// Resolves `vite-plus/test` from the project's root as its own test files do, since a test registers with one copy and only that copy hands its function back.
// Every crush project gets it: the runner through `vitestProvideKey`, and the merge and report tests, which live in crush's tree, as their import of it.
type DiscoverTests = (project: VitestContext['project']) => Promise<string[]>

const projectVitestPlugin = (root: string, discoverTests?: DiscoverTests): VitestPlugin => {
  let vitest = ''
  return {
    name: 'crush:vitest',
    enforce: 'pre',
    configureVitest: async ({ project }: VitestContext): Promise<void> => {
      const resolved = await project.vite.pluginContainer.resolveId('vite-plus/test', join(root, 'package.json'), { ssr: true })
      if (!resolved) throw new Error(missingVitestOf(root))
      vitest = resolved.id
      project.provide(vitestProvideKey, vitest)
      if (discoverTests) project.provide(recordTestFilesProvideKey, await discoverTests(project))
    },
    resolveId: (source: string, importer?: string): string | null => (source === 'vite-plus/test' && importer?.startsWith(judgeFolder) ? vitest : null),
  }
}

// The paths a related explore names, from the project's root, leaving out the phases crush adds to Vitest's filter, or null for a full explore.
// Vitest starts every project's configureVitest together, so each reads the paths off the filter itself rather than waiting on another.
const namedPathsOf = (root: string, related: string[] | undefined): string[] | null => {
  if (!related) return null
  const named = related.map((path) => resolve(root, path)).filter((path) => !path.startsWith(judgeFolder))
  return named.map((path) => relative(root, path))
}

// Hands the explore project Vitest's `--sequence.seed`, which its search draws from, so a seed given on the command line repeats a run, and the paths a related explore names.
const exploreSeedPlugin = (root: string): { name: string; configureVitest: (context: VitestContext) => void } => ({
  name: 'crush:explore-seed',
  configureVitest: ({ vitest, project }: VitestContext) => {
    project.provide(exploreSeedProvideKey, vitest.config.sequence.seed)
    project.provide(explorePathsProvideKey, namedPathsOf(root, vitest.config.related))
  },
})

// Plans every project source as Vitest starts the project, then serves each one's instrumented code as it loads, planning again whenever a source's text has changed.
// The counters and runner load natively, never through Vite.
// A cached transform is reused only while the plan it was built from holds, since its counter numbers come from that plan.
// The graph's facts outlive each replan, so a changed source rereads only itself.
// `root` is the project's own folder, where its record lives, which a phase project rooted in crush's tree does not share.
type CrushPluginInput = { root: string; entries: string[]; jsx: boolean; plugins: readonly ForkPlugin[]; steps: boolean; mutation: MutationSettings; explore: boolean; discoverTests: DiscoverTests }

export const crushPlugin = ({ root, entries, jsx, plugins, steps, mutation, explore, discoverTests }: CrushPluginInput): CrushPlugin => {
  let planned: Planned | null = null
  let planning: Promise<Planned> | null = null
  let record: CrushRecord | null = null
  const speed: PlanSpeed = { plan: 0, cachedPlan: 0, built: 0, cached: 0, writes: 0 }
  const write = measureWritesOf(speed)
  let publish = (): void => {}
  const recordOf = (): CrushRecord => {
    if (record) return record
    if (!explore) {
      record = write(() => openRecord(recordPathOf(root)))
      return record
    }
    const { data, error } = openCurrentRecord(recordPathOf(root))
    if (error) throw error
    record = data
    return record
  }

  let testFiles = new Set<string>()
  let imports: ReturnType<typeof cachedImportsOf>
  const cache = reachCacheOf()
  const replan = (): Promise<Planned> => {
    if (planning) return planning
    const started = performance.now()
    planning = plannedOf(root, recordOf(), { entries, jsx, resolveImport: imports.resolve, cache, plugins, steps, mutation }, write, explore, testFiles)
      .then(({ data, error }) => {
        const ms = performance.now() - started
        if (data?.cached) {
          speed.cachedPlan += ms
          speed.cached += 1
        } else {
          speed.plan += ms
          speed.built += 1
        }
        publish()
        if (error) throw error
        planned = data
        return data
      })
      .finally(() => {
        planning = null
      })
    return planning
  }

  return {
    name: 'crush',
    enforce: 'pre',
    config: (): ReturnType<CrushPlugin['config']> => ({ test: { server: { deps: { external: [nativePattern] } } } }),
    configResolved: (config: ResolvedConfig): void => {
      // A config that selects the record project for explore would run a record under `--mode explore`, which reads as an explore that found nothing, so that run is refused.
      if (config.mode === 'explore' && !explore) throw new Error('crush ran under --mode explore with record projects; use exploreProject')
    },
    watchChange: (): void => imports?.clear(),
    configureVitest: async ({ vitest, project, defineCacheKeyGenerator }: VitestContext): Promise<void> => {
      if (!explore) root = project.config.root
      imports = cachedImportsOf((id, importer) => project.vite.pluginContainer.resolveId(id, importer, { ssr: true }))
      testFiles = new Set(await discoverTests(project))
      publish = (): void => project.provide(planSpeedKey, { ...speed })
      // A part stands only while its test file does, so a deleted file's part goes before anything reads the parts, and the sites it caught fall to the files left.
      const db = recordOf()
      if (explore) {
        const markers = getWorking(db).length
        if (markers) throw new Error(markedExploreOf(markers))
        const initial = await (planning ?? planned ?? replan())
        if (vitest.config.related) vitest.config.related = [...new Set([...vitest.config.related, join(judgeFolder, exploreTest)])]
        defineCacheKeyGenerator?.(() => (planned ?? initial).hash)
        clearExploreRuns(db)
        return
      }
      clearGoneTestFiles(db, root, write)
      // A marker a killed run left standing would hold up this run's phases, and no test file works before the project starts.
      write(() => clearWorking(db))
      clearRefusal(root)
      // The passes a killed run's shards ended would let this run's shards go on before the others, so a judge clears them before any shard starts.
      if (project.config.provide[phaseProvideKey] === 'judge') write(() => clearPasses(db))
      // One record marker covers the project, leaving each file's evidence in one transaction.
      if (project.config.provide[phaseProvideKey] === 'record') {
        const marker = `record-${process.pid}`
        write(() => markWorking(db, marker))
        vitest.onClose(async () => {
          // A record that reran every test file's baseline and kept each part confirms the state the last clean judge judged.
          const ran = new Set(vitest.state.getFiles().map(({ filepath }) => relative(root, filepath)))
          write(() => setRecordedState(db, ran))
          const error = await unmarkWorking(db, marker, write)
          if (error) throw error
        })
      }
      const initial = await (planning ?? planned ?? replan())

      defineCacheKeyGenerator?.(() => (planned ?? initial).hash)
    },
    transform: async (source: string, id: string): Promise<Transformed> => {
      const path = relative(root, id.split('?')[0] ?? id)
      const current = await (planning ?? planned ?? replan())
      const kept = current.byPath.get(path)
      // An uninstrumented project file still marks itself loaded, so a test whose steps fell can be asked whether its work moved there.
      if (!kept) return leavesUninstrumented(path) ? { code: markedOutside(source, path, countersPath), map: null } : null
      if (kept.plan.hash === hashOf(source)) return { code: kept.code, map: null }
      imports.clear()
      const updated = await replan()
      return { code: updated.byPath.get(path)?.code ?? source, map: null }
    },
  }
}

// The mutation settings as a project writes them, each left out taking its default.
type Mutation = z.input<typeof mutationSettingsInput>

// Each command runs one Vitest project. A related record selects the test files reached by the supplied paths.
// The root is the project's own folder, as `import.meta.dirname` of its config gives it, where crush keeps `.crush`.
// `entries` are globs from the root naming the files code outside the project starts from, as a CLI or a server, which with the tests reach the rest.
// `removableTests` selects which tests can be considered for removal and the owed pass's backup collection: tests carrying `meta.answers`, or `all`.
// `jsx` plans `.jsx` and `.tsx` files and maps them in the whole-project graph; off by default, it leaves them out of both, counting what they import as reached.
// `steps` turns off the questions comparing each test's steps with the count it states, which are on unless a project says otherwise.
// `forks` are the project's fork plugins, each naming an export whose calls crush removes and the text each removal leaves; crush ships none.
// `exclude` names test files `include` reaches that crush never judges, such as integration suites too slow to rerun per site.
// `mutation` chooses the mutants a record makes: `excludedMutators`, `outcomes`, `excludedCalls` and `excludedProps`, each with its default.
type CrushProjectsInput = {
  root: string
  include: string[]
  entries: string[]
  mode?: string
  jsx?: boolean
  exclude?: string[]
  removableTests?: RemovableTests
  steps?: boolean
  redundant?: boolean
  forks?: ForkPlugin[]
  mutation?: Mutation
  explore?: ExploreLimits
}

// Every command runs in the project's own pool, since a test may change the working folder only in a process of its own.
// The runner reloads each file's modules itself, so workers share them, and as many run as the judge command has shards.
const workers = { isolate: false, maxWorkers: judgeCoordinators.length } as const

const discoverTestsOf = ({ root, include, exclude = [] }: Pick<CrushProjectsInput, 'root' | 'include' | 'exclude'>): DiscoverTests => {
  let files: Promise<string[]> | undefined
  return (project) => (files ??= project.globFiles(include, ['**/node_modules/**', ...exclude, ...commandTests], root).then((paths) => paths.map((path) => relative(root, path).replaceAll('\\', '/')).toSorted()))
}

// A related command names its paths through Vitest's own `related` filter, which would leave out crush's own test files, so each is added to the filter and the named paths are read off it.
type RelatedPathsInput = {
  vitest: VitestContext['vitest']
  root: string
  own: string[]
}

const relatedPathsOf = ({ vitest, root, own }: RelatedPathsInput): string[] => {
  const named = namedPathsOf(root, vitest.config.related) ?? []
  if (vitest.config.related) vitest.config.related = [...new Set([...vitest.config.related, ...own])]

  return named
}

export const questionsProject = ({ root, include, exclude, removableTests = 'all', steps = true }: CrushProjectsInput): CrushProject => ({
  plugins: [
    projectVitestPlugin(root, discoverTestsOf({ root, include, exclude })),
    {
      name: 'crush:questions-related',
      configureVitest: ({ vitest, project }: VitestContext): void => project.provide(questionsRelatedProvideKey, relatedPathsOf({ vitest, root, own: [join(judgeFolder, reportTest)] })),
    },
  ],
  test: {
    name: 'questions',
    root: judgeFolder,
    include: [reportTest],
    provide: { [rootProvideKey]: root, [removableTestsProvideKey]: removableTests, [stepsProvideKey]: steps },
    ...workers,
  },
})

export const stressesProject = ({ root }: CrushProjectsInput): CrushProject => ({
  plugins: [projectVitestPlugin(root)],
  test: {
    name: 'stresses',
    root: judgeFolder,
    include: [stressesTest],
    provide: { [rootProvideKey]: root },
    ...workers,
  },
})

const recordProjectWithTests = ({ root, include, entries, jsx = false, exclude = [], removableTests = 'all', steps = true, forks = [], mutation: written = {} }: CrushProjectsInput, discoverTests: DiscoverTests): CrushProject => {
  const plugins = forkPluginsInput.parse(forks)
  const mutation = mutationSettingsInput.parse(written)
  return {
    plugins: [projectVitestPlugin(root), crushPlugin({ root, entries, jsx, plugins, steps, mutation, explore: false, discoverTests })],
    test: {
      name: 'record',
      root,
      include,
      exclude: ['**/node_modules/**', ...exclude, ...commandTests],
      runner: runnerPath,
      ...workers,
      provide: { [phaseProvideKey]: 'record', [rulesProvideKey]: rulesKeyOf({ version: recordVersion, tool: toolHashOf(), settings: { steps, forks: plugins, mutation } }), [removableTestsProvideKey]: removableTests },
    },
  }
}

export const recordProject = (input: CrushProjectsInput): CrushProject => recordProjectWithTests(input, discoverTestsOf(input))

export const judgeProject = (input: CrushProjectsInput): CrushProject => {
  const discoverTests = discoverTestsOf(input)
  const project = recordProjectWithTests(input, discoverTests)
  const { root, redundant = false } = input
  const coordinators = judgeCoordinators.map((name) => join(judgeFolder, name))
  return {
    plugins: [
      ...project.plugins,
      {
        name: 'crush:judge-files',
        configureVitest: async ({ vitest, project }: VitestContext): Promise<void> => {
          project.provide(judgeRelatedProvideKey, relatedPathsOf({ vitest, root, own: coordinators }))
          project.provide(judgeRedundantProvideKey, redundant)
          project.provide(judgeShardsProvideKey, Math.min(judgeCoordinators.length, project.config.maxWorkers))
          const files = await discoverTests(project)
          project.provide(
            judgeFilesProvideKey,
            files.map((path) => join(root, path)),
          )
        },
      },
    ],
    // The coordinators live in crush's own folder, under the project's `node_modules` once crush is installed, so the judge excludes nothing beyond the files it names.
    test: { ...project.test, name: 'judge', include: coordinators, exclude: [], provide: { ...Object(project.test.provide), [phaseProvideKey]: 'judge', [judgeRelatedProvideKey]: [] } },
  }
}

type PluginProjectInput = CrushProjectsInput & { name: string; coordinator: string; metaKey: string }

// Another plugin's command, as explore's own is: its coordinator test runs under the plugin's mode against the planned record, with the counters loaded.
export const pluginProject = ({ name, coordinator, metaKey, ...options }: PluginProjectInput): CrushProject => {
  const project = exploreProject(options)
  return { ...project, test: { ...project.test, name, root: options.root, include: [coordinator], exclude: [], provide: { ...Object(project.test.provide), [pluginMetaKeyProvideKey]: metaKey } } }
}

export const exploreProject = ({ root, include, exclude, entries, jsx = false, removableTests = 'all', steps = true, forks = [], mutation: written = {}, explore = {} }: CrushProjectsInput): CrushProject => {
  const plugins = forkPluginsInput.parse(forks)
  const mutation = mutationSettingsInput.parse(written)
  return {
    plugins: [projectVitestPlugin(root), crushPlugin({ root, entries, jsx, plugins, steps, mutation, explore: true, discoverTests: discoverTestsOf({ root, include, exclude }) }), exploreSeedPlugin(root)],
    test: {
      name: 'explore',
      root: judgeFolder,
      include: [exploreTest],
      runner: runnerPath,
      ...workers,
      provide: {
        [rootProvideKey]: root,
        [phaseProvideKey]: 'property',
        [pluginMetaKeyProvideKey]: null,
        [exploreLimitsProvideKey]: exploreLimitsInput.parse(explore),
        [removableTestsProvideKey]: removableTests,
        [rulesProvideKey]: rulesKeyOf({ version: recordVersion, tool: toolHashOf(), settings: { steps, forks: plugins, mutation } }),
      },
    },
  }
}
