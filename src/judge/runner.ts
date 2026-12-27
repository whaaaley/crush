import { join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { inject, vi } from 'vite-plus/test'
import type { RunnerTestCase, RunnerTestFile, RunnerTestSuite } from 'vite-plus/test'
import type { CrushInput, PlanInput } from '../instrument/instrument.schema.ts'
import { suiteJustificationsOf } from '../justify/edges/load.ts'
import { type JudgeEdges, openCurrentJudgeEdges } from './edges/judge.edges.ts'
import { throwSiteOf } from '../capture/capture.operations.ts'
import { reachedFrom } from '../graph/symbols/symbols.ts'
import { basisOf, hashOf, unitFieldsOf, unitKeyOf } from '../record/record.operations.ts'
import { measureWritesOf } from '../record/edges/record.db.ts'
import type { CapturedPart } from '../record/edges/parts.db.ts'
import type { SiteVerdict } from '../record/edges/site-verdicts.db.ts'
import type { JudgePass } from '../record/edges/passes.db.ts'
import { judgePasses } from '../crush.tables.ts'
import { entryAt, itemAt, present } from '../utils/lookup.ts'
import { eachInOrder, firstInOrder } from '../utils/order.ts'
import type { z } from 'zod'
import { CrushError, failed, thrownToVitest } from '../utils/errors.ts'
import { type Safe, safeAsync } from '../utils/safe.ts'
import { clearedCalls, isLiteralJustification, loadId, readMetadata, setObservations, state, stepLimitOf, unreadBy } from './counters.ts'
import {
  type AnsweredSite,
  answerSitesOf,
  answeringRidersOf,
  backupRidersOf,
  candidatesHashOf,
  caughtOf,
  creditedOf,
  groupOf,
  type Hooked,
  fileFailureOf,
  runFailureOf,
  hookedOf,
  type Hooks,
  type HookSequence,
  metaOf,
  pointKeyOf,
  type Rider,
  isUnsteadyReached,
  ridersOf,
  ridingSidesOf,
  type Shard,
  shareOf,
  suitedOf,
  stalePartsOf,
  runKeyOf,
  testDisplayNameOf,
  testFileOfKey,
  testKeyOf,
  testsUnderOf,
  timedOutPattern,
  type Verdict,
} from './judge.operations.ts'
import type { Candidate, Judged, LoadedTestFile, TestName, Verified } from './judge.schema.ts'
import { droppedStrays } from './edges/strays.ts'
import { hasRefusal, markRefusal, readJudgeSource, readJudgeSourceNullable } from './edges/judge.fs.ts'
import { mergeJudged } from './edges/merge.ts'
import { browserModuleOutput, runnerModuleOutput, workerStateOutput } from './edges/vitest.schema.ts'
import { type BaselineSpeed, type JudgeSpeed, judgeSpeedOf, now } from './edges/speed.ts'
import {
  pluginMetaKeyProvideKey,
  judgeCoordinators,
  judgeFilesProvideKey,
  judgeRedundantProvideKey,
  judgeRelatedProvideKey,
  judgeShardsProvideKey,
  phaseProvideKey,
  recordPathOf,
  rootProvideKey,
  rulesProvideKey,
  vitestProvideKey,
} from './edges/vitest.ts'
import { changedDuringRunOf, failedJudgingOf, stalePlanOf } from './refusals.ts'

// This file loads natively from crush's own tree, where `vite-plus/test` names crush's copy, and the project's tests register with the copy the plugin resolved from the project, whose test functions only that copy can hand back.
// The values the command project provides reach the worker whichever copy reads them, so crush's own `inject` finds the project's copy.
const vitestPath = inject(vitestProvideKey)
if (!vitestPath) thrownToVitest(new Error(`crush's runner needs ${vitestProvideKey}, the project's vite-plus/test, which the command project provides`))
const phase = inject(phaseProvideKey)
if (!phase) thrownToVitest(new Error(`crush's runner needs ${phaseProvideKey}, the pass its project runs, which the command project provides`))
const { TestRunner } = runnerModuleOutput.parse(await import(vitestPath))

// A judging pass keeps each export's calls in every file's baseline; its reruns run under no current test, so they keep none.
state.isCapturing = phase === 'record' || phase === 'judge'

// Vitest's own collector and starter, which load a test file and register or run its tests, from the copy the project's tests register with.
// Neither is a public export, so each is reached through the file Vitest's browser runner imports it from.
const browserModuleURL = new URL('./browser.js', import.meta.resolve('vitest', pathToFileURL(vitestPath).href)).href
const { collectTests, startTests } = browserModuleOutput.parse(await import(browserModuleURL))
const judgeFiles = inject(judgeFilesProvideKey)
// Only `judge:redundant` searches a caught site's other tests for a second catcher.
const isRedundantSearched = inject(judgeRedundantProvideKey) ?? false

// Vitest's private worker state, which it keeps on a global its types do not declare.
const workerStateOf = (): Safe<z.infer<typeof workerStateOutput>, CrushError> => {
  const parsed = workerStateOutput.safeParse(Object.getOwnPropertyDescriptor(globalThis, '__vitest_worker__')?.value)
  return parsed.success ? { data: parsed.data, error: null } : failed(`crush found no module cache in Vitest's worker state: ${parsed.error.message}`)
}

// What every verdict's basis rests on beside its riders and reads, worked out from the command settings.
const rules = inject(rulesProvideKey)
if (!rules) thrownToVitest(new Error(`crush's runner needs ${rulesProvideKey}, what its verdicts rest on, which the command project provides`))

// One test of this file as judging and the report read it.
type Ran = Rider & {
  name: TestName
  passed: boolean
  failure: string | null
  steps: number
  ns: number
  answers: string[]
  keeps: string | null
  statedSteps: number | null
  stepsReason: string | null
  fn: Hooked
  plain: Hooked
  suited: Hooked
  hasSuiteHooks: boolean
  // The ticks the test's own part took in its last rerun, its body inside its each-hooks, which a suited rerun's suite hooks leave out as the baseline's count does.
  bodyTicks: () => number
  // Bounds the test's own part alone, or nothing for none, leaving the run's own limit to everything around it.
  budgeted: (budget: number) => void
}

// A test's title with every describe above it, outermost first, leaving out the file.
const titlesOf = (task: RunnerTestCase | RunnerTestSuite): string[] => (task.suite ? [...titlesOf(task.suite), task.name] : [task.name])

const nameOf = (task: RunnerTestCase): TestName => ({ groups: task.suite ? titlesOf(task.suite) : [], title: task.name })

const testKeysIn = (root: string, files: RunnerTestFile[]): Map<string, string> => {
  const keys = new Map<string, string>()
  for (const each of files) {
    const file = relative(root, each.filepath)
    const seen = new Map<string, number>()
    const visit = (task: RunnerTestFile['tasks'][number]): void => {
      if (task.type === 'suite') task.tasks.forEach(visit)
      else keys.set(task.id, testKeyOf(file, nameOf(task), seen))
    }

    each.tasks.forEach(visit)
  }

  return keys
}

// The key of each place code runs that no test body runs, by the id it runs under: the file's load, its own hooks and every suite's hooks.
const runKeysOf = (testFile: RunnerTestFile, file: string): Map<string, string> => {
  const keys = new Map([
    [loadId, runKeyOf({ file, titles: null })],
    [testFile.id, runKeyOf({ file, titles: [] })],
  ])
  const walk = (suite: RunnerTestSuite): void => {
    for (const task of suite.tasks) {
      if (task.type !== 'suite') continue
      keys.set(task.id, runKeyOf({ file, titles: titlesOf(task) }))
      walk(task)
    }
  }

  walk(testFile)
  return keys
}

// Every suite around a test, outermost first, the file's own included.
const suitesOf = (task: RunnerTestCase): RunnerTestSuite[] => {
  const suites: RunnerTestSuite[] = []
  for (let suite: RunnerTestSuite | undefined = task.suite; suite; suite = suite.suite) suites.unshift(suite)
  if (suites[0] !== task.file) suites.unshift(task.file)
  return suites
}

// A test's two reruns, each hook bound to the arguments Vitest calls it with.
// The plain one runs the body inside its `aroundEach`, `beforeEach` and `afterEach`, which every rerun needs so nothing leaks into the next.
// The suited one runs that inside its suites' `aroundAll`, `beforeAll` and `afterAll` too, since the baseline's suite work is torn down by judging, and a mutant in that work takes effect only when it runs again.
const rerunsOf = (task: RunnerTestCase, sequence: HookSequence, body: Parameters<typeof caughtOf>[0]): Pick<Ran, 'plain' | 'suited' | 'hasSuiteHooks' | 'bodyTicks' | 'budgeted'> => {
  const levels = suitesOf(task).map((suite) => ({ suite, hooks: TestRunner.getSuiteHooks(suite) }))
  const each: Hooks = {
    before: levels.map(({ suite, hooks }) => hooks.beforeEach.map((hook) => () => hook(task.context, suite))),
    after: levels.toReversed().map(({ suite, hooks }) => hooks.afterEach.map((hook) => () => hook(task.context, suite))),
    around: levels.flatMap(({ suite, hooks }) => hooks.aroundEach.map((hook) => (use: () => Promise<void>) => hook(use, task.context, suite))),
  }
  const all: Hooks[] = levels.map(({ suite, hooks }) => ({
    before: [hooks.beforeAll.map((hook) => () => hook(suite))],
    after: [hooks.afterAll.map((hook) => () => hook(suite))],
    around: hooks.aroundAll.map((hook) => (use: () => Promise<void>) => hook(use, suite)),
  }))
  const hooked = hookedOf({ sequence, wraps: 'test', hooks: each, body: caughtOf(body) })
  const measured = { ticks: 0, budget: 0 }
  // A budget bounds the test's own part alone, so work its suite hooks do around it never spends the test's allowance.
  const plain = async (): Promise<Error | null> => {
    const from = state.ticks
    const outer = state.limit
    if (measured.budget) state.limit = from + measured.budget
    const error = await hooked()
    measured.ticks = state.ticks - from
    // The suite hooks' own allowance resumes past the ticks the test's part took, which spent the test's budget, never theirs.
    state.limit = measured.budget && outer ? outer + measured.ticks : outer
    return error
  }
  const hasSuiteHooks = levels.some(({ hooks }) => hooks.beforeAll.length + hooks.afterAll.length + hooks.aroundAll.length > 0)
  const budgeted = (budget: number): void => {
    measured.budget = budget
  }
  return { plain, suited: suitedOf({ sequence, suites: all, body: plain }), hasSuiteHooks, bodyTicks: () => measured.ticks, budgeted }
}

// Bounds the test's own part by its baseline and gives suite hooks their own allowance.
const suiteHookTickCeiling = 10_000_000

const failureOf = async (ran: Ran): Promise<Error | null> => {
  state.ticks = 0
  state.isLimitHit = false
  state.limit = suiteHookTickCeiling
  ran.budgeted(stepLimitOf(ran.ticks))
  // A mutant can leave the runtime's stack depth changed, as one emptying the finally that restores it, and a later inline snapshot then finds no frame, so each rerun puts it back.
  const stackTraceLimit = Error.stackTraceLimit
  try {
    return await ran.fn()
  } finally {
    state.limit = 0
    Error.stackTraceLimit = stackTraceLimit
  }
}

const rerun = async (ran: Ran): Promise<boolean> => !(await failureOf(ran))

// Every test of a test file's tree, in run order.
const testsOf = (suite: RunnerTestSuite): RunnerTestCase[] => suite.tasks.flatMap((task) => (task.type === 'suite' ? testsOf(task) : [task]))

// What loading a test file again after a broken state needs: the file, the plan its counters number by, its passing tests by id, and which of them rerun inside their suite hooks.
type ReloadInput = { testFile: RunnerTestFile; plan: PlanInput; passing: Map<string, Ran>; isSuited: ReadonlySet<string>; loaded: ReadonlySet<string> }

// The sites a forced fresh run switches on from the start, the tests that may catch them, and whether any suite hook of the file failed on the baseline.
type JudgeFileEdges = Pick<JudgeEdges, 'getPlan' | 'clearJudged' | 'getPartStampNullable' | 'getNextGeneration' | 'setJudged'>

// The file's own load ticks and each test's baseline ticks bound the fresh run's load and tests.
type ForcedRunInput = { edges: Pick<JudgeEdges, 'getPlan'>; filepath: string; keys: ReadonlySet<string>; eligible: ReadonlySet<string>; isHookBroken: boolean; loadTicks: number; ticksOf: ReadonlyMap<string, number> }

// One whole run of a freshly loaded test file, as a plain mutated run gives it: each suite inside its `beforeAll`, `afterAll` and `aroundAll`, each test inside its own hooks.
type TreeRunInput = {
  file: RunnerTestFile
  sequence: HookSequence
  keyOf: (task: RunnerTestCase) => string
  limitOf: (key: string) => number
  isEligible: (key: string) => boolean
  isHookBroken: boolean
}

// The first test of the run that failed, whether a suite's own hooks failed, which fails every test under it as Vitest skips them, whether the failure that decided the run came only from running out of time, and how many tests it ran.
type TreeRun = { failed: string[]; isHookFailed: boolean; isTimedOut: boolean; ran: number }

const treeRunOf = async ({ file, sequence, keyOf, limitOf, isEligible, isHookBroken }: TreeRunInput): Promise<TreeRun> => {
  const run: TreeRun = { failed: [], isHookFailed: false, isTimedOut: false, ran: 0 }
  // Every test under a suite, keyed in order, for a suite whose hooks kept its tests from running.
  const keysOfTask = (task: RunnerTestSuite['tasks'][number]): string[] => {
    if (task.mode === 'skip' || task.mode === 'todo') return []
    return task.type === 'suite' ? keysUnder(task) : [keyOf(task)]
  }
  const keysUnder = (suite: RunnerTestSuite): string[] => suite.tasks.flatMap(keysOfTask)
  // Runs a suite inside its own hooks, answering the keys of every test under it.
  const runSuite = async (suite: RunnerTestSuite): Promise<string[]> => {
    const keys: string[] = []
    const hooks = TestRunner.getSuiteHooks(suite)
    const all: Hooks = {
      before: [hooks.beforeAll.map((hook) => () => hook(suite))],
      after: [hooks.afterAll.map((hook) => () => hook(suite))],
      around: hooks.aroundAll.map((hook) => (use: () => Promise<void>) => hook(use, suite)),
    }
    // Suites and tests run in order, as Vitest runs them.
    const runTask = async (task: RunnerTestSuite['tasks'][number]): Promise<void> => {
      if (task.mode === 'skip' || task.mode === 'todo') return
      if (task.type === 'suite') {
        keys.push(...(await runSuite(task)))
        return
      }

      // The first failure decides the run, so later tests are skipped while every suite's own hooks still run.
      // Every test takes its key in order, a skipped one included, so a repeated title is numbered as the baseline numbered it.
      const key = keyOf(task)
      keys.push(key)
      if (run.failed.length) return
      const { plain } = rerunsOf(task, sequence, TestRunner.getTestFn(task))
      state.ticks = 0
      state.limit = limitOf(key)
      run.ran += 1
      const error = await plain()
      state.limit = 0
      // Only a test that may judge the site, one whose baseline and unforced rerun passed, can catch it, so another's failure leaves the run going.
      if (!error || !isEligible(key)) return
      if (timedOutPattern.test(error.message)) run.isTimedOut = true
      run.failed.push(key)
    }
    const children = async (): Promise<Error | null> => {
      await eachInOrder(suite.tasks, runTask)
      return null
    }

    const error = await hookedOf({ sequence, wraps: 'suite', hooks: all, body: children })()
    // A hook failing before its suite's tests ran left them unkeyed, so they take their keys now, in order.
    if (error && !keys.length) keys.push(...keysUnder(suite))
    // A suite hook's failure is a catch only for a test under it that may judge the site, and only in a file whose suite hooks all passed on the baseline, since a hook broken without any mutant shows nothing about it, and a mutant can move which suite is which.
    const witness = keys.find(isEligible)
    if (!error || !witness || isHookBroken) return keys
    run.isHookFailed = true
    // A failing suite hook decides the run's verdict when no test failed first, so its timeout keeps the verdict from reuse.
    if (!run.failed.length && timedOutPattern.test(error.message)) run.isTimedOut = true
    if (!run.failed.length) run.failed.push(witness)
    return keys
  }

  await runSuite(file)
  return run
}

// Whether any suite hook of a test file failed on its baseline run, the file's own included, which shows a hook failing whatever any mutant does.
const isHookBrokenOf = (suite: RunnerTestSuite): boolean => Boolean(suite.result?.errors?.length) || suite.tasks.some((task) => task.type === 'suite' && isHookBrokenOf(task))

// The tests a file registered with another Vitest copy, the project root, and how to clear that file's part of this phase.
type UnfoundInput = { unfound: string[]; root: string; clearPart: () => void }

// A test whose function the runner's copy cannot hand back reruns as a throw at every site, each read as a catch, so its file stops the run with its stale part gone.
const refuseUnfound = ({ unfound, root, clearPart }: UnfoundInput): CrushError | null => {
  if (!unfound.length) return null
  clearPart()
  markRefusal(root)
  const lines = [
    `crush found no test function for ${unfound.join(', ')}`,
    `The tests registered with another Vitest copy than the runner loads, here ${vitestPath}.`,
    "Every site's rerun would fail and score as caught, so no site is judged.",
  ]
  return new CrushError(lines.join('\n'))
}

// A site's verdict from its riders, with rerun cost and whether a timeout bars reuse.
type Judgement = Pick<Verdict, 'status' | 'catcher' | 'backup'> & { reruns: number; isTimedOut: boolean }

// The riders of one site, cheapest first, the site as an answer names it, and whether tests reached it though none rides it.
type JudgeInput = { riders: Ran[]; site: AnsweredSite; isReachedUntold: boolean; isRedundantSearched: boolean }

// Reruns a site's riders until one fails, then looks for a backup among the tests of other groups, a test answering a question about this site first, since an answer counts only where its test is the catcher or the backup.
// A catch or backup from a wall-clock timeout must be judged again.
// A site with no riders that tests still reached, as a weighed site whose replacement no baseline told apart, survives, since nothing would notice it.
type SecondCatchInput = { riders: Ran[]; catcher: Ran; site: AnsweredSite; isRedundantSearched: boolean }

// The first test of another group that fails with the site switched on, a test answering a question about it first, and the reruns that took.
// Without `judge:redundant`, only the tests answering a question about the site are tried, since their answer counts only where they catch.
const secondCatchOf = async ({ riders, catcher, site, isRedundantSearched }: SecondCatchInput): Promise<{ backup: string | null; reruns: number; isTimedOut: boolean }> => {
  let reruns = 0
  const caughtBy = async (other: Rider): Promise<{ backup: string; isTimedOut: boolean } | null> => {
    reruns += 1
    // oxlint-disable-next-line typescript/consistent-type-assertions -- every rider comes out of `passing`, whose tests all ran.
    const failure = await failureOf(other as Ran)
    return failure ? { backup: other.key, isTimedOut: timedOutPattern.test(failure.message) } : null
  }
  const candidates = isRedundantSearched ? backupRidersOf({ riders, catcher, site }) : answeringRidersOf({ riders, catcher, site })
  const found = await firstInOrder(candidates, caughtBy)
  return { backup: found?.backup ?? null, reruns, isTimedOut: found?.isTimedOut ?? false }
}

// A plain judge stops at the first catch, and only `judge:redundant` searches the other groups for a second catcher, which is what makes a test redundant.
const judge = async ({ riders, site, isReachedUntold, isRedundantSearched }: JudgeInput): Promise<Judgement> => {
  if (!riders.length) return { status: isReachedUntold ? 'survived' : 'unreached', catcher: null, backup: null, reruns: 0, isTimedOut: false }
  let reruns = 0
  // The site is switched on in the shared counters, so its riders rerun one at a time, stopping at the first catch, and the backup search at the first other group's.
  const caughtBy = async (rider: Ran): Promise<Judgement | null> => {
    reruns += 1
    const failure = await failureOf(rider)
    if (!failure) return null
    const isTimedOut = timedOutPattern.test(failure.message)
    const second = await secondCatchOf({ riders, catcher: rider, site, isRedundantSearched })
    reruns += second.reruns
    return { status: 'caught', catcher: rider.key, backup: second.backup, reruns, isTimedOut: isTimedOut || second.isTimedOut }
  }

  return (await firstInOrder(riders, caughtBy)) ?? { status: 'survived', catcher: null, backup: null, reruns, isTimedOut: false }
}

// A test file's literal justifications as a unit of its own, beside its top level, whose hash leaves them out.
const metadataUnitOf = (path: string): string => unitKeyOf(path, '<metadata>')

type PlanReadIndexes = {
  hashOfPath: ReadonlyMap<string, string>
  keyOfUnit: ReadonlyMap<number, string>
  unitHashes: ReadonlyMap<string, string>
}

// Indexes the read units in the worker's plan. Dynamic source hashes belong to the file that read them.
const planReadIndexesOf = (plan: PlanInput): PlanReadIndexes => {
  const hashOfPath = new Map<string, string>()
  const keyOfUnit = new Map<number, string>()
  const unitHashes = new Map<string, string>()
  for (const { path, hash, units } of [...plan.files, ...plan.tests]) {
    hashOfPath.set(path, hash)
    for (const unit of units) {
      const key = unitKeyOf(path, unit.name)
      keyOfUnit.set(unit.index, key)
      unitHashes.set(key, unit.hash)
    }
  }
  return { hashOfPath, keyOfUnit, unitHashes }
}

// A side or site some suite hook took is judged by rerunning its tests inside their suite hooks, which redo that work; any other reruns plain, without the cost of those hooks.
const rawAt = (counted: ReadonlyMap<number, ReadonlySet<string>>, index: number): string[] => [...(counted.get(index) ?? [])]

// A test file's observations as judging reads them: the tests under each suite, the raw observations before crediting, what each site's mutant changed and which functions each test entered, and its passing tests, those rerunning inside their suite hooks, those failing even unforced, and those holding steady.
type Observed = {
  testsUnder: Map<string, string[]>
  raw: { hits: Map<number, Set<string>>; reach: Map<number, Set<string>>; repeats: Map<number, Set<string>> }
  infected: Map<number, Set<string>>
  entries: Map<number, Set<string>>
  passing: Map<string, Ran>
  rerunFailing: string[]
  isSuited: Set<string>
  steady: Set<string>
}

type RidersInput = { observed: Pick<Observed, 'testsUnder' | 'passing' | 'isSuited' | 'steady'>; reached: Iterable<string>; rawIds: readonly string[] }

// The riders of a site in one file, a suite hook's included: those rerun inside their suite hooks, which redo that work, and those whose own body reached it.
// An unsteady test does different work on two runs with nothing forced, so it never rides, since its verdicts would differ between judges.
const ridersFor = ({ observed: { testsUnder, passing, isSuited, steady }, reached, rawIds }: RidersInput): Ran[] => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- every rider comes out of `passing`, whose tests all ran.
  const riders = (ridersOf(reached, passing) as Ran[]).filter(({ key }) => steady.has(key))
  // A site code reached at load is judged by a fresh run of the whole file, so every test credited with it rides.
  if (rawIds.includes(loadId) || !rawIds.some((id) => testsUnder.has(id))) return riders
  const bodyKeys = new Set(rawIds.flatMap((id) => passing.get(id)?.key ?? []))
  return riders.filter(({ key }) => isSuited.has(key) || bodyKeys.has(key))
}

// One test file's baseline as judging once per site keeps it: the file, its observations, and its credited hits, reach and repeats and the sites its mutants weighed.
// A test file's top levels and its tests' own units in run order, which the reads of a verdict whose riders ran there take up to its last rider.
type FileUnits = { tops: string[]; ownUnits: string[][]; prefixes: Map<number, readonly string[]> }

type Collected = {
  path: string
  testFile: RunnerTestFile
  observed: Observed
  hits: Map<number, Set<string>>
  reach: Map<number, Set<string>>
  repeats: Map<number, Set<string>>
  weighed: Set<number>
  // What the file's baseline read outside the instrumented files by hash, which a verdict resting on its tests rests on too.
  readsHash: string
  // The file's part without its verdicts, built while its counters held its baseline, kept only by the shard that writes it.
  part: Omit<Judged, 'verdicts' | 'reused'> | null
  // The ticks the file took to load and each test's baseline ticks, which bound a fresh run of the file.
  loadTicks: number
  ticksOf: Map<string, number>
  // The sources the file's baseline loaded.
  loaded: Set<string>
  // The calls to exports its run captured, for a stale part this shard writes, or null where nothing was captured.
  calls: CapturedPart['calls'] | null
  // Whether the file failed before any test ran, so it keeps its failing part but owns no verdict.
  isLoadFailed: boolean
  // The hash of the file's literal justifications without their bases, or null for a file with none.
  justificationsHash: string | null
  // The ids of the passing tests that read a literal justification, themselves or through a suite hook or the file's load running over them.
  metadataReaders: Set<string>
}

// What the runner keeps across the files and passes its worker runs.
type RunnerSession = {
  pass: typeof phase | 'collect'
  isRunningPass: boolean
  coordinationError: Error | null
  recordSpeed: BaselineSpeed
  judgeSpeed: JudgeSpeed
  verificationCandidates: { list: Candidate[]; hash: string } | null
  ran: Map<string, Ran>
  edges: JudgeEdges | null
  plan: PlanInput | null
  planReadIndexes: PlanReadIndexes | null
  // The sites each question a catch answers asks about, by its id.
  answerSites: Map<string, ReadonlySet<string>> | null
  // Each planned switch and crush by key, built from the plan once a worker, which a forced fresh run switches on.
  forcible: { switches: Map<string, number>; crushes: Map<string, Pick<CrushInput, 'point' | 'forced'>> } | null
  // The site each fork point of the worker's plan names, built once with the plan it reads.
  siteKeyOfPoint: Map<number, string> | null
  keys: Map<string, string>
  displaySeen: Map<string, number>
  unfound: string[]
  // The ticks this file's modules took to load, which bound a forced fresh run's load.
  loadTicks: number
  // A refused file's failure, rethrown once the file is reported and the counters are cleared for the next file in this worker.
  refusal: Error | null
  // The sources each test file refused for a stale plan had loaded, by its path, so an unjudged site of theirs still has a file whose part holds it.
  staleLoads: Map<string, ReadonlySet<string>>
  // The files a suite end or the files' end has judged, since a file that throws as it loads runs no suite end.
  judgedFiles: Set<string>
  // Every test file's baseline, kept to judge each site once over its riders from all of them.
  collected: Collected[]
  // The test files whose parts this shard writes.
  ownedFiles: ReadonlySet<string>
  // The sources a related judge judges, every file reading one collected beside them, or null for a judge of every site.
  relatedSources: ReadonlySet<string> | null
}

// Vitest's own runner, crediting each test's fork sides and sites to it, then judging every site this file's tests reached, inside this file's own run.
// Vitest constructs the runner a project names, so this builds its own runner and returns it with crush's hooks in place of the ones they wrap.
export default function CrushRunner(config: ConstructorParameters<typeof TestRunner>[0]): InstanceType<typeof TestRunner> {
  const runner = new TestRunner(config)
  // The hooks of Vitest's own runner that crush's run before or after.
  const base = {
    onAfterRunFiles: runner.onAfterRunFiles.bind(runner),
    onAfterRunSuite: runner.onAfterRunSuite.bind(runner),
    onAfterRunTask: runner.onAfterRunTask.bind(runner),
    onBeforeRunSuite: runner.onBeforeRunSuite.bind(runner),
    onBeforeRunTask: runner.onBeforeRunTask.bind(runner),
  }
  const session: RunnerSession = {
    pass: phase,
    isRunningPass: false,
    coordinationError: null,
    recordSpeed: { started: 0, ended: 0, writes: 0 },
    judgeSpeed: judgeSpeedOf(),
    verificationCandidates: null,
    ran: new Map<string, Ran>(),
    edges: null,
    plan: null,
    planReadIndexes: null,
    answerSites: null,
    forcible: null,
    siteKeyOfPoint: null,
    keys: new Map<string, string>(),
    displaySeen: new Map<string, number>(),
    unfound: [],
    loadTicks: 0,
    refusal: null,
    staleLoads: new Map(),
    judgedFiles: new Set<string>(),
    collected: [],
    ownedFiles: new Set(),
    relatedSources: null,
  }

  // Each test of the current file by key with the ticks its baseline took, which bound its part of a fresh run.
  const baselineTicksOf = (): Map<string, number> => new Map([...session.ran.values()].map(({ key, ticks }) => [key, ticks]))

  // A worker runs several files, so it opens the record, which the plugin made before any file ran, once.
  const currentEdgesOf = (): Safe<JudgeEdges, CrushError> => {
    if (session.edges) return { data: session.edges, error: null }
    const opened = openCurrentJudgeEdges(recordPathOf(phase === 'property' ? inject(rootProvideKey) : runner.config.root), (write) => measureWritesOf(session.pass === 'record' ? session.recordSpeed : session.judgeSpeed)(write))
    session.edges = opened.data
    return opened
  }

  // Puts each task's justifications behind a getter that notes who reads them, so a verdict resting on a reader rests on their text, even one reading only how many there are.
  const watchMetadata = (file: RunnerTestFile): void => {
    const path = relative(runner.config.root, file.filepath)
    const watch = (task: RunnerTestCase | RunnerTestSuite): void => {
      const { meta } = task
      const { justifies } = meta
      if (justifies !== undefined) {
        const get = (): typeof justifies => {
          readMetadata(path)
          return justifies
        }
        const set = (value: unknown): void => {
          Object.defineProperty(meta, 'justifies', { value, writable: true, enumerable: true, configurable: true })
        }
        Object.defineProperty(meta, 'justifies', { get, set, enumerable: true, configurable: true })
      }
      if (task.type === 'suite') for (const each of task.tasks) watch(each)
    }
    const { error } = unreadBy(() => watch(file))
    if (error) thrownToVitest(error)
  }

  // Every test file of the project runs in this one worker, so each loads its modules afresh, as an isolated worker would.
  const onBeforeCollect = (): void => {
    vi.resetModules()
  }

  // A worker can run several files, so each file starts from empty counters.
  // The modules load before runner, so what they took is kept here and their sides and sites stay recorded.
  const onBeforeRunFiles = async (files: RunnerTestFile[]): Promise<void> => {
    if (phase === 'property') return
    if (judgeFiles && !session.isRunningPass) {
      const coordinator = itemAt(files, 0)
      coordinator.meta.crushJudgeSpeed = session.judgeSpeed
      const index = judgeCoordinators.findIndex((name) => coordinator.filepath.endsWith(`/${name}`))
      const count = inject(judgeShardsProvideKey)
      // A coordinator past the shards that run at once judges nothing, since the others would wait at a pass's end for one that cannot start.
      if (index >= count) return
      session.coordinationError = await runJudge(judgeFiles, { index, count })
      return
    }
    for (const file of files) watchMetadata(file)
    if (session.pass === 'record') session.recordSpeed = { started: now(), ended: 0, writes: 0 }
    session.loadTicks = state.ticks
    state.limit = 0
    session.ran.clear()
    session.keys = testKeysIn(runner.config.root, files)
    session.displaySeen.clear()
    session.unfound = []
  }

  // A suite's `beforeAll` and `afterAll` run under the suite's own id, which judging credits to every test under it.
  const onBeforeRunSuite = async (suite: RunnerTestSuite): Promise<void> => {
    await base.onBeforeRunSuite(suite)
    state.current = suite.id
  }

  // A file is judged as its own suite ends, before Vitest reports it, so a judging failure fails the file where Vitest shows it, and the worker goes on to the next file.
  const onAfterRunSuite = async (suite: RunnerTestSuite): Promise<void> => {
    state.current = suite.suite?.id ?? ''
    if (phase !== 'property' && suite.file === suite && (!judgeFiles || session.isRunningPass)) await judgeOrVerify(suite.file)
    await base.onAfterRunSuite(suite)
  }

  // The next file's modules load under the load id from empty counters, and the next pass starts from them too.
  const clearCounters = (): void => {
    setObservations(state)
    state.metadataReaders.clear()
    state.passes.clear()
    state.repeats.clear()
    state.weighed.clear()
    state.infected.clear()
    state.entries.clear()
    state.current = loadId
    state.ticks = 0
    clearedCalls(state)
  }

  const judgeOrVerify = async (file: RunnerTestFile): Promise<void> => {
    session.judgedFiles.add(file.id)
    if (session.pass === 'record') {
      session.recordSpeed.ended = now()
      file.meta.crushBaselineSpeed = session.recordSpeed
    }
    const { data: edges, error: recordError } = currentEdgesOf()
    // The verify phase reruns this file's tests with every candidate forced together, where the first phase judges each site alone.
    const verification = session.verificationCandidates
    let error: Error | null = recordError
    const path = relative(runner.config.root, file.filepath)
    if (edges) {
      if (session.pass === 'collect') edges.clearFileFailure(path, session.ran.size > 0)
      const judgeWork = session.pass === 'collect' ? (): Promise<Error | null> => collectFile(edges, file) : (): Promise<Error | null> => recordFile(edges, file)
      const work = verification ? (): Promise<Error | null> => verifyFile(edges, file, verification.list, verification.hash) : judgeWork
      if (session.pass === 'record') {
        const result = await safeAsync(work)
        error = result.error ?? result.data
      } else error = await edges.marked(`${process.pid}-${file.id}`, work)
    }
    // Vitest imports a file's modules before onBeforeRunFiles, so the sources it loaded are cleared only once its work is done, failed or not, since the next file in this worker would otherwise read them as its own.
    state.loaded.clear()
    state.outside.clear()
    state.entered = new Set()
    // A refused run stops once the file is reported, as refusing means; any other failure fails this file alone, since a throw would end the worker's run and leave every later file in it unjudged.
    if (error && hasRefusal(runner.config.root)) session.refusal = error
    else if (error) file.result = { ...file.result, state: 'fail', errors: [...(file.result?.errors ?? []), { name: error.name, message: error.message, stack: error.stack }] }

    const failure = runFailureOf(file)
    if (edges && failure !== null && (session.pass !== 'record' || error)) edges.setFileFailure(path, failure)

    clearCounters()
  }

  const onBeforeRunTask = async (task: RunnerTestCase): Promise<void> => {
    await base.onBeforeRunTask(task)
    if (phase === 'property') {
      const { data: loaded, error: loadError } = await loadTestFilesDeclaring(inject(pluginMetaKeyProvideKey))
      if (loadError) thrownToVitest(loadError)
      task.context.crushLoadedTestFiles = loaded
      return
    }
    if (judgeFiles && !session.isRunningPass) {
      if (session.coordinationError) thrownToVitest(session.coordinationError)
      return
    }
    state.current = task.id
    state.steps = 0
    state.ticks = 0
  }

  const onAfterRunTask = async (task: RunnerTestCase): Promise<void> => {
    if (phase === 'property') return base.onAfterRunTask(task)
    if (judgeFiles && !session.isRunningPass) return
    const passed = task.result?.state === 'pass'
    const [failure] = task.result?.errors ?? []
    const file = relative(runner.config.root, task.file.filepath)
    const key = entryAt(session.keys, task.id, 'the test registered in this file')
    const name = testDisplayNameOf(file, nameOf(task), session.displaySeen)
    // A count no answer could close would ask forever, so a test stating one is refused here, where its meta enters.
    const { data: read, error: readError } = unreadBy(() => metaOf(task.meta))
    if (readError) thrownToVitest(readError)
    const { data: stated, error: refusal } = read
    if (refusal) thrownToVitest(new CrushError(`${key}: ${refusal.message}`))
    const fn: ReturnType<typeof TestRunner.getTestFn> | undefined = TestRunner.getTestFn(task)
    // The copy that registered the test hands its function back, so another copy gives none.
    if (fn === undefined) {
      session.unfound.push(key)
    } else {
      const reruns = rerunsOf(task, runner.config.sequence.hooks, fn)
      session.ran.set(task.id, {
        key,
        name,
        ticks: state.ticks,
        group: groupOf(file, name.groups),
        passed,
        failure: passed ? null : (failure?.message ?? 'failed'),
        steps: state.steps,
        ns: Math.round((task.result?.duration ?? 0) * 1_000_000),
        ...stated,
        ...reruns,
        fn: reruns.plain,
      })
    }

    state.current = task.suite?.id ?? task.file.id
    base.onAfterRunTask(task)
  }

  const onAfterRunFiles = async (files: RunnerTestFile[]): Promise<void> => {
    if (phase === 'property' || (judgeFiles && !session.isRunningPass)) return base.onAfterRunFiles(files)
    // Every file judges in the one shared counters state, so files are judged one at a time.
    const unjudged = files.filter(({ id }) => !session.judgedFiles.has(id))
    await eachInOrder(unjudged, judgeOrVerify)

    const { error: afterError } = await safeAsync(() => base.onAfterRunFiles(files))
    // The refusal comes first, since Vitest's cleanup failing after it says less about what went wrong.
    const thrown = session.refusal ?? afterError
    session.refusal = null
    if (thrown) thrownToVitest(thrown)
  }

  // Each shard runs every pass over its share of the files in its own worker, and ends each pass before any shard starts the next, since the owed work, the merge and the joint check each read every shard's parts.
  const runJudge = async (files: string[], shard: Shard): Promise<Error | null> => {
    const { data: edges, error } = currentEdgesOf()
    if (error) return error
    const root = runner.config.root
    const baselines = edges.getJudged({ withHits: false })
    session.plan ??= edges.getPlan({ withRewrites: false })
    const { hashOfPath } = (session.planReadIndexes ??= planReadIndexesOf(session.plan))
    const currentHashOf = (path: string): string | null => {
      const kept = hashOfPath.get(path)
      if (kept !== undefined) return kept
      const source = readJudgeSourceNullable(root, path)
      return source === null ? null : hashOf(source)
    }
    const staleParts = stalePartsOf({ parts: baselines, testFiles: files.map((path) => relative(root, path)), hashOf: currentHashOf })
    const missing = new Set(staleParts.map(({ file }) => file))
    let collectFiles = files
    session.relatedSources = null
    const paths = (inject(judgeRelatedProvideKey) ?? []).map((path) => relative(root, resolve(root, path.replaceAll('\\', '/'))))
    // A site verdict owned by a test file gone since was dropped with that file's part, so only a whole judge gives its site to the files that remain.
    const current = new Set(files.map((path) => relative(root, path)))
    const isTestGone = (): boolean => {
      const keys = present(session.plan).files.flatMap(({ switches, crushes }) => [...switches, ...crushes].map(({ key }) => key))
      return [...edges.getSiteVerdicts(keys).values()].some(({ owner }) => owner !== null && !current.has(owner))
    }
    if (paths.length && !paths.includes('') && !isTestGone()) {
      const matches = (file: string): boolean => paths.some((path) => file === path || file.startsWith(path + sep))
      const nodes = edges.getReachNodes()
      const out = new Map([...Map.groupBy(edges.getReachEdges(), ({ fromKey }) => fromKey)].map(([key, links]) => [key, links.map(({ toKey }) => toKey)]))
      const reached = reachedFrom(
        out,
        nodes.filter(({ file }) => matches(file)).map(({ key }) => key),
      )
      const sources = new Set(nodes.filter(({ key }) => reached.has(key)).map(({ file }) => file))
      const tests = new Set(baselines.filter(({ file, reads }) => matches(file) || reads.some(({ path }) => sources.has(path))).map(({ file }) => file))
      const backwards = new Map<string, string[]>()
      for (const [from, destinations] of out) {
        for (const to of destinations) {
          const previous = backwards.get(to)
          if (previous) previous.push(from)
          else backwards.set(to, [from])
        }
      }
      const upstream = reachedFrom(backwards, [...reached])
      for (const { key, file } of nodes) if (missing.has(file) && upstream.has(key)) tests.add(file)
      if (baselines.length) for (const file of missing) tests.add(file)
      if (!files.some((path) => tests.has(relative(root, path)) || matches(relative(root, path)))) return null
      // A site is judged once over its riders from every file, so a related judge judges the sources the paths reach and those its named test files read, collecting every file that reads one.
      // A test file new or changed since its part has reads no run knows yet, so with one a related judge judges every site, where a part stale only for a source it read adds that source.
      const isTestChanged = staleParts.some(({ file, changes }) => changes.some(({ path }) => path === file))
      if (!isTestChanged) {
        const changedSources = staleParts.flatMap(({ changes }) => changes.map(({ path }) => path))
        const judged = new Set([...sources, ...changedSources, ...baselines.filter(({ file }) => matches(file)).flatMap(({ reads }) => reads.map(({ path }) => path))])
        const readers = new Set(baselines.filter(({ file, reads }) => matches(file) || reads.some(({ path }) => judged.has(path))).map(({ file }) => file))
        collectFiles = files.filter((path) => readers.has(relative(root, path)))
        session.relatedSources = judged
      }
    }
    const failed = new Map<string, string>()
    const { data: worker, error: workerError } = workerStateOf()
    if (workerError) return workerError
    const provided = worker.providedContext
    const run = async (pass: 'collect' | 'verify', paths: string[]): Promise<void> => {
      const started = performance.now()
      session.pass = pass
      // Tests read the collect pass as the judge phase, the name crushPhase gives it.
      Reflect.set(provided, phaseProvideKey, pass === 'collect' ? 'judge' : pass)
      session.judgedFiles.clear()
      try {
        // Every file in the joint check forces the same list the merge just saved.
        if (pass === 'verify' && paths.length) {
          const list = edges.getCandidates()
          session.verificationCandidates = { list, hash: candidatesHashOf(list) }
        }
        // The files' tests share one module loader and counters state, so files run one at a time.
        const runFile = async (path: string): Promise<void> => {
          // A spare coordinator ending in this worker leaves no test current, so each file clears the counters itself and loads under the load id.
          clearCounters()
          state.isCapturing = pass === 'collect' && missing.has(relative(root, path))
          const results = await startTests([path], runner)
          for (const file of results) {
            if (file.result?.state !== 'fail') continue
            const failedPath = relative(root, file.filepath)
            const firstFailure = testsOf(file).find(({ result }) => result?.state === 'fail')
            const message = file.result.errors?.[0]?.message ?? firstFailure?.result?.errors?.[0]?.message ?? 'test failed'
            if (!failed.has(failedPath)) failed.set(failedPath, message)
          }
        }
        await eachInOrder(paths, runFile)
      } finally {
        session.verificationCandidates = null
        session.judgeSpeed[pass === 'collect' ? 'judge' : 'verify'].ms += performance.now() - started
      }
    }
    // A shard ends each pass in the record, with its failure if it threw, and waits for every other shard to end it before starting the next.
    // A pass only the first shard runs, as the merge, is ended by it alone, so the others wait for its end rather than their own.
    const ended = async (pass: JudgePass, work: () => Promise<Error | null>, shards = shard.count): Promise<Error | null> => {
      const { data: failure, error: thrown } = await safeAsync(work)
      const error = thrown ?? failure
      if (shards === shard.count || !shard.index) edges.setPassEnded({ pass, shard: shard.index, failure: error?.message ?? null })
      return error ?? (await edges.passEnded({ pass, shards }))
    }
    const mine = (paths: readonly string[]): string[] => shareOf(paths, shard)
    // The passes of this shard, answering the first failure that stops it.
    const passes = async (): Promise<Error | null> => {
      // What this judge would judge: crush's rules, every planned file and test by hash, and the test files it runs.
      // What a test read outside them, or its environment, only a rerun of its baseline shows, which a record confirming the state did.
      const plan = present(session.plan)
      const fileHashes = plan.files.map(({ path, hash }) => [path, hash])
      const testHashes = plan.tests.map(({ path, hash, metadataHash }) => [path, hash, metadataHash ?? null])
      const judgedStateHash = hashOf(JSON.stringify([rules, fileHashes, testHashes, files.map((path) => relative(root, path)).toSorted()]))
      // Every shard reads the parts before any shard's judging rewrites one, so all of them choose the same files and agree on whether anything moved since the last clean judge.
      let isJudged = false
      const planError = await ended('plan', async () => {
        // `judge:redundant` searches what a plain judge left unsearched, so it never ends early on a plain judge's state.
        isJudged = !isRedundantSearched && edges.getRecordedStateNullable() === judgedStateHash
        return null
      })
      if (planError) return planError
      // A judge of the same parts, sources and settings as the last clean one, every baseline rerun by a record since, judges every site as it did, so each pass ends with the record as that judge left it.
      // The first shard spends the record's confirmation, once every shard read it, so a judge with no record before it judges again.
      if (isJudged) {
        if (!shard.index) edges.clearRecordedState()
        const skipped = async (pass: Exclude<JudgePass, 'plan'>): Promise<Error | null> => await ended(pass, async () => null, pass === 'merge' ? 1 : shard.count)
        return await firstInOrder(['judge', 'parts', 'merge', 'verify'] as const, skipped)
      }

      // Every shard runs every test file's baseline and judges its share of the sites once over their riders from all of them.
      session.ownedFiles = new Set(mine(collectFiles).map((path) => relative(root, path)))
      const judgeError = await ended('judge', async () => {
        await run('collect', collectFiles)
        const judgedAt = performance.now()
        // Judging reads only the units its reruns enter, so with no current test the counters record no hit, reach or weighing a rerun would leave behind.
        state.current = ''
        await judgeSites(present(session.plan), shard)
        session.judgeSpeed.judge.ms += performance.now() - judgedAt
        // Judging reruns record into the counters the last file left, so they clear before the joint check reads its own baseline.
        clearCounters()
        return null
      })
      if (judgeError) return judgeError
      // Every shard's site verdicts are saved, so each writes its own files' parts before any merges them.
      // Shards writing their parts at once keep retaking the write lock until another's insert waits out SQLite's busy timeout, so each writes once the shards before it ended theirs.
      const partsError = await ended('parts', async () => {
        const turn = await edges.passEnded({ pass: 'parts', shards: shard.index })
        if (turn) return turn
        writeParts(edges)
        return null
      })
      if (partsError) return partsError
      // The first shard alone merges every part, which the others wait for before checking its candidates.
      const merge: { holds: (() => void) | null } = { holds: null }
      const mergeWork = async (): Promise<Error | null> => {
        if (shard.index) return null
        const mergedAt = performance.now()
        const merged = mergeJudged(edges, root)
        session.judgeSpeed.merge += performance.now() - mergedAt
        if (merged.error) return merged.error
        merge.holds = merged.data.saveHolds
        return null
      }
      const mergeError = await ended('merge', mergeWork, 1)
      if (mergeError) return mergeError
      const runVerify = async (): Promise<null> => {
        await run('verify', mine(collectFiles))
        return null
      }
      const verifyError = await ended('verify', runVerify)
      if (verifyError) return verifyError
      if (merge.holds) {
        const heldAt = performance.now()
        merge.holds()
        session.judgeSpeed.merge += performance.now() - heldAt
      }
      // Every shard ended its joint check, so the first saves what this judge judged once nothing failed.
      // A related judge judged only the sites a change reached, so it leaves the state a whole judge would save unsaved.
      if (!failed.size && !shard.index && !session.relatedSources && !isRedundantSearched) edges.setJudgedState(judgedStateHash)
      return failed.size ? new CrushError(`${failedJudgingOf(failed.size)}\n${[...failed].map(([path, message]) => `${path}: ${message}`).join('\n')}`) : null
    }
    session.isRunningPass = true
    const { data: stopped, error: thrown } = await safeAsync(passes)
    const failure = thrown ?? stopped
    // A shard stopping early ends every pass it has not, with why, so no other shard waits at one for it.
    if (failure) for (const pass of judgePasses) edges.setPassEnded({ pass, shard: shard.index, failure: failure.message })
    state.isCapturing = false
    Reflect.set(provided, phaseProvideKey, phase)
    session.isRunningPass = false
    return failure
  }

  // Loads a test file again in fresh module state and registers its tests anew, as Vitest's own collector does, with nothing recorded while it loads.
  const reloadedFileOf = async (filepath: string): Promise<Safe<RunnerTestFile>> => {
    vi.resetModules()
    const { current } = state
    state.current = ''
    const { data: files, error } = await safeAsync(() => collectTests([filepath], runner))
    state.current = current
    if (error) return { data: null, error }
    const file = itemAt(files, 0)
    watchMetadata(file)
    return { data: file, error: null }
  }

  // One whole run of a test file loaded with the sites forced from the start, as a plain mutated run: caught by the first test that failed, or by none when the load itself failed, else survived.
  // The load keeps the step limit the file's own load set, each test the limit its baseline set, and the forced modules are cleared after, so nothing judged later sees them.
  const forcedRunOf = async ({ edges, filepath, keys, eligible, isHookBroken, loadTicks, ticksOf }: ForcedRunInput): Promise<{ status: 'caught' | 'survived'; catcher: string | null; reruns: number; isTimedOut: boolean }> => {
    session.plan ??= edges.getPlan({ withRewrites: false })
    const { files } = session.plan
    session.forcible ??= {
      switches: new Map(files.flatMap(({ switches }) => switches.map(({ key, index }) => [key, index]))),
      crushes: new Map(files.flatMap(({ crushes }) => crushes.map(({ key, point, forced }) => [key, { point, forced }]))),
    }
    if (keys.size === 1) state.site = session.forcible.switches.get(itemAt([...keys], 0)) ?? -1
    for (const key of keys) {
      const forcedCrush = session.forcible.crushes.get(key)
      if (forcedCrush) state.forced.set(forcedCrush.point, forcedCrush.forced)
    }

    state.ticks = 0
    state.limit = stepLimitOf(loadTicks)
    const { data: file, error: loadError } = await reloadedFileOf(filepath)
    state.limit = 0
    const reloaded = file ? testKeysIn(runner.config.root, [file]) : new Map<string, string>()
    const keyOf = (task: RunnerTestCase): string => entryAt(reloaded, task.id, 'the test registered in the reloaded file')
    // A test the baseline never ran has no limit of its own, so it keeps the load's.
    const limitOf = (key: string): number => stepLimitOf(ticksOf.get(key) ?? loadTicks)
    const run = loadError || file.result?.state === 'fail' ? null : await treeRunOf({ file, sequence: runner.config.sequence.hooks, keyOf, limitOf, isEligible: (key) => eligible.has(key), isHookBroken })
    state.site = -1
    state.forced = new Map()
    // Forced code may have written into any module it reached, a dependency included, so every module is cleared after the run.
    vi.resetModules()
    if (!run) return { status: 'caught', catcher: null, reruns: 0, isTimedOut: false }
    const [failed] = run.failed
    if (failed || run.isHookFailed) return { status: 'caught', catcher: failed ?? null, reruns: run.ran, isTimedOut: run.isTimedOut }
    return { status: 'survived', catcher: null, reruns: run.ran, isTimedOut: false }
  }

  // Loads the file again in fresh module state after a site's runs broke it, and points every passing test's reruns at its tests there, by their ids, which a fresh load gives again.
  // A source changed since the plan would load under other counter numbers, so the file refuses to load again.
  const reloadPassing = async ({ testFile, plan, passing, isSuited, loaded }: ReloadInput): Promise<Error | null> => {
    const root = runner.config.root
    const changed = plan.files.filter(({ path, hash }) => loaded.has(path) && hashOf(readJudgeSource(root, path)) !== hash)
    if (changed.length) return new CrushError(stalePlanOf(changed.map(({ path }) => path)))
    const { data: file, error } = await reloadedFileOf(testFile.filepath)
    if (error) return error
    const tasks = new Map(testsOf(file).map((task) => [task.id, task]))
    for (const [id, ran] of passing) {
      const task = tasks.get(id)
      const fn = task ? TestRunner.getTestFn(task) : undefined
      if (!task || !fn) {
        passing.delete(id)
        continue
      }

      const reruns = rerunsOf(task, runner.config.sequence.hooks, fn)
      passing.set(id, { ...ran, ...reruns, fn: isSuited.has(ran.key) ? reruns.suited : reruns.plain })
    }

    return null
  }

  // Keeps a test file's baseline to judge its sites once over every file's riders, judging nothing yet.
  // The counters clear their repeats and weighed sites in place for the next file, so the file keeps copies of them.
  const collectFile = async (edges: JudgeFileEdges, testFile: RunnerTestFile): Promise<Error | null> => {
    const root = runner.config.root
    const path = relative(root, testFile.filepath)
    const unfound = refuseUnfound({ unfound: session.unfound, root, clearPart: () => edges.clearJudged(path) })
    if (unfound) return unfound
    const { data: justifications, error: metaError } = suiteJustificationsOf(path, testFile, isLiteralJustification)
    if (metaError) {
      edges.clearJudged(path)
      markRefusal(root)
      return metaError
    }

    const stale = refuseStale(edges, testFile, present(session.plan))
    if (stale) return stale
    const observed = await observedOf(testFile, isHookBrokenOf(testFile), false)
    // The collect pass runs once runJudge has read the plan and indexed what it reads.
    const { hashOfPath } = present(session.planReadIndexes)
    const outside = [...state.outside].map((each) => [each, hashOf(readJudgeSource(root, each))])
    // Sources and the test file are read function by function, so the file-level digest covers only what it read outside them.
    const readsHash = hashOf(JSON.stringify(outside.toSorted(([left = ''], [right = '']) => left.localeCompare(right))))
    const part = session.ownedFiles.has(path) ? partOf({ testFile, path, observed, hashOfPath }) : null
    const kept: Collected = {
      path,
      testFile,
      observed,
      hits: state.hits,
      reach: state.reach,
      repeats: new Map(state.repeats),
      weighed: new Set(state.weighed),
      readsHash,
      part,
      loadTicks: session.loadTicks,
      ticksOf: baselineTicksOf(),
      loaded: new Set(state.loaded),
      calls: part && state.isCapturing ? exportCallsOf(testFile, path) : null,
      isLoadFailed: !session.ran.size && testFile.result?.state === 'fail',
      // A written basis is computed from the verdicts' reads, so the hash leaves it out and writing one changes nothing a reader read.
      justificationsHash: justifications?.length ? hashOf(JSON.stringify(justifications.map(({ basis: _basis, ...rest }) => rest))) : null,
      metadataReaders: new Set([...state.metadataReaders].flatMap((id) => (observed.passing.has(id) ? [id] : (observed.testsUnder.get(id) ?? [])))),
    }
    session.collected.push(kept)
    return null
  }

  type PartInput = { testFile: RunnerTestFile; path: string; observed: Observed; hashOfPath: ReadonlyMap<string, string> }

  // A test file's part from its baseline as the counters now hold it, its verdicts aside: its tests, hits and passes, the functions its passing tests entered, and what it read.
  const partOf = ({ testFile, path, observed, hashOfPath }: PartInput): Omit<Judged, 'verdicts' | 'reused'> => {
    const root = runner.config.root
    const plan = present(session.plan)
    const keyOf = (id: string): string => session.ran.get(id)?.key ?? id
    const hits: Judged['hits'] = []
    const passes: Judged['passes'] = []
    const isReached = (planned: (typeof plan.files)[number]): boolean => planned.points.some(({ index }) => state.hits.has(index * 2) || state.hits.has(index * 2 + 1)) || planned.switches.some(({ index }) => state.reach.has(index))
    for (const planned of plan.files.filter(isReached)) {
      for (const point of planned.points) {
        const siteKey = pointKeyOf(planned.path, point.decision)
        // Each point counts its true side at the odd counter after its false one.
        const sides = [
          [point.index * 2 + 1, 'true'],
          [point.index * 2, 'false'],
        ] as const
        for (const [counter, sideName] of sides) {
          const passed = state.passes.get(counter)
          if (passed) passes.push({ siteKey, side: sideName, passes: passed })
          for (const id of state.hits.get(counter) ?? []) hits.push({ siteKey, side: sideName, testKey: keyOf(id) })
        }

        for (const id of state.repeats.get(point.index) ?? []) hits.push({ siteKey, side: 'repeat', testKey: keyOf(id) })
      }

      for (const site of planned.switches) for (const id of state.reach.get(site.index) ?? []) hits.push({ siteKey: site.key, side: 'reached', testKey: keyOf(id) })
    }
    const tests: Judged['tests'] = [...session.ran.values()].map(({ key, name, passed, failure, steps, ticks, ns, answers, keeps, statedSteps, stepsReason }) => ({
      key,
      name,
      passed,
      failure,
      steps,
      ticks,
      ns,
      answers,
      keeps,
      statedSteps,
      stepsReason,
      isSteady: observed.steady.has(key),
    }))
    // A file that threw while it loaded registered no test, so it keeps one failing entry under its load.
    const [loadError] = testFile.result?.errors ?? []
    if (loadError && !tests.length) {
      tests.push({ key: runKeyOf({ file: path, titles: null }), passed: false, failure: loadError.message, steps: 0, ticks: 0, ns: 0, answers: [], keeps: null, statedSteps: null, stepsReason: null, isSteady: false })
    }

    // Only a test whose baseline and unforced rerun passed shows what the code does, so the functions kept as entered are those such a test's baseline entered.
    const sourceUnits = new Map(plan.files.flatMap(({ path: source, units }) => units.flatMap(({ index, name }) => (name ? [[index, unitKeyOf(source, name)] as const] : []))))
    const entered = [...observed.entries].flatMap(([index, ids]) => {
      const unit = sourceUnits.get(index)
      return unit ? [...ids].flatMap((id) => observed.passing.get(id)?.key ?? []).map((testKey) => ({ unit, testKey })) : []
    })
    const outsideReads = [...state.outside].map((each) => ({ path: each, hash: hashOf(readJudgeSource(root, each)) }))
    const reads = [...state.loaded].map((each) => ({ path: each, hash: entryAt(hashOfPath, each, `the loaded path ${each}`) })).concat(outsideReads)
    const { data: justifications } = suiteJustificationsOf(path, testFile, isLiteralJustification)
    return {
      file: path,
      hash: hashOf(readJudgeSource(root, path)),
      tests,
      justifications: justifications ?? [],
      hits,
      entered,
      reads,
      rerunFailing: observed.rerunFailing,
      passes,
      outside: [...state.outside].toSorted(),
      changed: [],
      assignees: [],
      sequence: { generation: 0, units: [] },
      failure: fileFailureOf(testFile),
    }
  }

  // Writes the parts of this shard's files with the verdicts each holds, once every shard saved the verdicts of its sites.
  const writeParts = (edges: JudgeEdges): void => {
    const plan = present(session.plan)
    const all = edges.getSiteVerdicts(plan.files.flatMap(({ switches, crushes }) => [...switches, ...crushes].map(({ key }) => key)))
    // A part names only its own file's tests, so a backup from another file lives in that file's part as a catch of its own, which the merge takes back as the backup.
    const placed = [...all.values()].flatMap((verdict): { path: string; verdict: SiteVerdict }[] => {
      if (verdict.owner === null) return []
      // A verdict a related judge kept may have its backup in a file it did not collect, which the backup's key names.
      const backupFile = verdict.backup === null ? null : testFileOfKey(verdict.backup)
      if (backupFile === null || backupFile === verdict.owner) return [{ path: verdict.owner, verdict }]
      return [
        { path: verdict.owner, verdict: { ...verdict, backup: null } },
        { path: backupFile, verdict: { ...verdict, catcher: verdict.backup, backup: null } },
      ]
    })
    const byFile = Map.groupBy(placed, ({ path }) => path)
    for (const { path, part, calls } of session.collected) {
      if (!part) continue
      const generation = edges.getNextGeneration(path)
      // A justification rests on the code its question's verdicts read, so a verdict that read none adds nothing to it.
      const verdicts = (byFile.get(path) ?? []).map(({ verdict: { key, status, catcher, backup, reruns, basis, isReused, readUnits, readsHash } }) => ({
        key,
        status,
        catcher,
        backup,
        reruns,
        basis,
        readHash: readUnits.length ? readsHash : undefined,
        reads: { generation, count: 0 },
        isReused,
        deferred: null,
      }))
      const judged = { ...part, sequence: { generation, units: [] }, verdicts, reused: verdicts.filter(({ isReused }) => isReused).length }
      edges.setJudged(judged, calls ? { calls, clearVerification: false } : undefined)
    }
  }

  // Judges each site of the shard's share once, over its riders from every collected file, cheapest first.
  // A site some file reached while its modules loaded needs a fresh load to judge, so it is set aside here.
  const judgeSites = async (plan: PlanInput, shard: Shard): Promise<(Omit<SiteVerdict, 'status'> & { status: SiteVerdict['status'] | 'load-time' })[]> => {
    const { collected } = session
    const passingOf = (): Map<string, Ran> => new Map(collected.flatMap(({ observed }) => [...observed.passing]))
    let passing = passingOf()
    const answerSites = passing.values().some(({ answers }) => answers.length > 0) ? (session.answerSites ??= answerSitesOf(plan.files)) : new Map<string, ReadonlySet<string>>()
    const fileOfKey = new Map(collected.flatMap((each) => [...each.observed.passing.values()].map(({ key }) => [key, each] as const)))
    type Site = { key: string; path: string; switchIndex: number | null; crush: (typeof plan.files)[number]['crushes'][number] | null }
    const sites: Site[] = plan.files.flatMap(({ path, switches, crushes }) => [
      ...switches.map(({ key, index }) => ({ key, path, switchIndex: index, crush: null })),
      ...crushes.map((crush) => ({ key: crush.key, path, switchIndex: null, crush })),
    ])
    const verdicts: Awaited<ReturnType<typeof judgeSites>> = []
    const { relatedSources } = session
    const judgedSites = relatedSources ? sites.filter(({ path }) => relatedSources.has(path)) : sites
    const mine = judgedSites.filter((_, at) => at % shard.count === shard.index)
    // A verdict rests on the rules, the site, its riders with their steps and what each rider's file read.
    const readsHashOf = new Map(collected.flatMap(({ readsHash, observed }) => [...observed.passing.values()].map(({ key }) => [key, readsHash] as const)))
    // A file whose suite hook failed on its baseline counts no hook failure as a catch, so each rider's basis holds whether its file's hooks broke.
    const isHookBrokenKey = new Set(collected.flatMap(({ testFile, observed }) => (isHookBrokenOf(testFile) ? [...observed.passing.values()].map(({ key }) => key) : [])))
    // A verdict made while no test up to its rider read the justifications holds no unit for them, so each rider's basis holds whether one does now.
    const isMetadataReadKey = new Set(
      collected.flatMap(({ metadataReaders, observed }) => {
        const passing = [...observed.passing]
        const first = passing.findIndex(([id]) => metadataReaders.has(id))
        return first === -1 ? [] : passing.slice(first).map(([, { key }]) => key)
      }),
    )
    const riderBasisOf = ({ key, ticks }: Ran): [string, number, string, boolean, boolean] => [key, ticks, readsHashOf.get(key) ?? '', isHookBrokenKey.has(key), isMetadataReadKey.has(key)]
    const basisOfSite = (key: string, riders: readonly Ran[], isReachedUntold: boolean): string => hashOf(JSON.stringify([rules, key, isReachedUntold, riders.map(riderBasisOf)]))
    // What a verdict read, by function and source top level, rests on each unit's text, so an edit to code it never read keeps the verdict.
    const { keyOfUnit, unitHashes, hashOfPath } = present(session.planReadIndexes)
    // Only a verdict of a test that read a justification rests on its file's justifications, by their hash as this run found them.
    const metadataHashes = new Map(collected.flatMap(({ path, justificationsHash }) => (justificationsHash ? [[metadataUnitOf(path), justificationsHash] as const] : [])))
    // A test reruns after every test of its file that ran before it, which may have left state it reads, so it reads all their units too, beside its file's and its sources' top levels.
    // Each file keeps its tests' own units once, in run order, and each test its place there, so no test holds a copy of what came before it.
    const placeOfTest = new Map<string, { file: FileUnits; at: number }>()
    for (const { path, observed, loaded, metadataReaders } of collected) {
      const ownUnits = new Map<string, string[]>()
      for (const [index, ids] of observed.entries) {
        const unit = keyOfUnit.get(index)
        if (unit === undefined) continue
        for (const id of ids) {
          const units = ownUnits.get(id)
          if (units) units.push(unit)
          else ownUnits.set(id, [unit])
        }
      }
      const file: FileUnits = { tops: [unitKeyOf(path, ''), ...[...loaded].map((each) => unitKeyOf(each, ''))], ownUnits: [], prefixes: new Map() }
      for (const [id, { key }] of observed.passing) {
        placeOfTest.set(key, { file, at: file.ownUnits.length })
        const own = ownUnits.get(id) ?? []
        file.ownUnits.push(metadataReaders.has(id) ? [...own, metadataUnitOf(path)] : own)
      }
    }
    // A file's top level the plan holds no hash for, as a test file's, is hashed whole, so an edit anywhere in it, a test body written inline included, reaches the verdicts reading it.
    const unitHashOf = (unit: string): string => {
      const held = unitHashes.get(unit) ?? metadataHashes.get(unit)
      if (held !== undefined) return held
      const [path, name] = unitFieldsOf(unit)
      if (name) return ''
      return hashOfPath.get(path) ?? hashOf(readJudgeSourceNullable(runner.config.root, path) ?? '')
    }
    const readsHashOfUnits = (units: readonly string[]): string => hashOf(JSON.stringify(units.map((unit) => [unit, unitHashOf(unit)])))
    // The units a site's verdict read: those its reachers' baselines entered, their files' loaded top levels, and those its own reruns entered.
    // Many sites share a file's last reaching test, so each file keeps the units read up to each test, built once.
    const prefixOf = (file: FileUnits, last: number): readonly string[] => {
      const held = file.prefixes.get(last)
      if (held) return held
      const units = new Set(file.tops)
      for (const own of file.ownUnits.slice(0, last + 1)) for (const unit of own) units.add(unit)
      const prefix = [...units]
      file.prefixes.set(last, prefix)
      return prefix
    }
    const readUnitsOf = (reachers: readonly Ran[], entered: Iterable<number>, metadataEntered: Iterable<string>): string[] => {
      const through = new Map<FileUnits, number>()
      for (const { key } of reachers) {
        const place = placeOfTest.get(key)
        if (place) through.set(place.file, Math.max(through.get(place.file) ?? -1, place.at))
      }
      const units = new Set<string>()
      for (const [file, last] of through) for (const unit of prefixOf(file, last)) units.add(unit)
      for (const index of entered) {
        const unit = keyOfUnit.get(index)
        if (unit !== undefined) units.add(unit)
      }
      for (const path of metadataEntered) units.add(metadataUnitOf(path))

      return [...units].toSorted()
    }
    const prior = currentEdgesOf().data?.getSiteVerdicts(mine.map(({ key }) => key)) ?? new Map<string, SiteVerdict>()
    const judgeSite = async (site: Site): Promise<void> => {
      const perFile = collected.map((each) => {
        const { observed, hits, reach, repeats } = each
        if (site.switchIndex !== null) {
          const index = site.switchIndex
          const reached = reach.get(index) ?? new Set<string>()
          const rawIds = rawAt(observed.raw.reach, index)
          const reachers = ridersFor({ observed, reached, rawIds })
          const isWeighed = each.weighed.has(index) && !rawIds.includes(loadId)
          const told = new Set([...(observed.infected.get(index) ?? [])].map((id) => observed.passing.get(id)))
          return { rawIds, reachers, riders: isWeighed ? reachers.filter((rider) => told.has(rider)) : reachers, isDropped: false, isUnsteady: isUnsteadyReached(reached, observed.passing, observed.steady) }
        }

        const crush = site.crush
        if (!crush) return { rawIds: [], reachers: [], riders: [], isDropped: false, isUnsteady: false }
        const sides = ridingSidesOf(crush)
        const reached = sides.flatMap((side) => [...((side === 'repeat' ? repeats.get(crush.point) : hits.get(crush.point * 2 + (side === 'true' ? 1 : 0))) ?? [])])
        const rawIds = sides.flatMap((side) => (side === 'repeat' ? rawAt(observed.raw.repeats, crush.point) : rawAt(observed.raw.hits, crush.point * 2 + (side === 'true' ? 1 : 0))))
        const passingHitAt = (index: number): boolean => [...(hits.get(index) ?? [])].some((id) => observed.passing.has(id))
        const isDropped = crush.crush === 'drop-operand' && (passingHitAt(crush.point * 2) || passingHitAt(crush.point * 2 + 1))
        const riders = ridersFor({ observed, reached, rawIds })
        return { rawIds, reachers: riders, riders, isDropped, isUnsteady: isUnsteadyReached(reached, observed.passing, observed.steady) }
      })
      const riders = perFile.flatMap(({ riders: each }) => each).toSorted((left, right) => left.ticks - right.ticks || left.key.localeCompare(right.key))
      // A source edited since the plan loads under other counter numbers, so none of its sites is judged against the stale plan, whichever shard's files saw the edit first.
      if (changedSources.has(site.path)) {
        verdicts.push(siteUnjudgedOf(site.key, loaderOf(site.path)))
        return
      }

      // A site only unsteady tests reached ran, but no rider can judge it, so it stays unjudged rather than asked about as unreached.
      if (!riders.length && perFile.some(({ isUnsteady }) => isUnsteady)) {
        verdicts.push(siteUnjudgedOf(site.key, loaderOf(site.path)))
        return
      }

      if (riders.some(({ key }) => broken.has(fileOfKey.get(key)))) {
        verdicts.push(siteUnjudgedOf(site.key, fileOfKey.get(riders[0]?.key ?? '')?.path ?? null))
        return
      }
      const isReachedUntold = site.switchIndex !== null ? perFile.some(({ reachers }) => reachers.length > 0) : perFile.some(({ isDropped }) => isDropped)
      const basis = basisOfSite(site.key, riders, isReachedUntold)
      const kept = prior.get(site.key)
      const loader = loaderOf(site.path)
      const ownerOf = (key: string | undefined): string | null => (key === undefined ? loader : (fileOfKey.get(key)?.path ?? loader))
      const isReusable = ({ basis: keptBasis, status, readUnits, readsHash }: SiteVerdict): boolean => keptBasis === basis && status !== 'unjudged' && readsHashOfUnits(readUnits) === readsHash
      const switchOn = (): void => {
        if (site.switchIndex !== null) state.site = site.switchIndex
        if (site.crush) state.forced.set(site.crush.point, site.crush.forced)
      }
      if (kept && isReusable(kept)) {
        // A reused verdict lives where this run's files place it, since the file that held it may have lost its tests.
        const owner = ownerOf(kept.catcher ?? riders[0]?.key)
        session.judgeSpeed.reused += 1
        // `judge:redundant` searches a reused catch it never searched for a second catcher, and judges nothing else about it again.
        const catcher = isRedundantSearched && kept.status === 'caught' && !kept.isBackupSearched ? riders.find(({ key }) => key === kept.catcher) : undefined
        if (!catcher) {
          verdicts.push({ ...kept, owner, isReused: true })
          return
        }

        switchOn()
        const second = await secondCatchOf({ riders, catcher, site: { key: site.key, answerSites }, isRedundantSearched })
        state.forced.clear()
        state.site = -1
        session.judgeSpeed.judge.reruns += second.reruns
        const searchedBasis = second.isTimedOut ? `timed-out:${kept.basis}` : kept.basis
        verdicts.push({ ...kept, backup: second.backup, reruns: kept.reruns + second.reruns, basis: searchedBasis, owner, isReused: true, isBackupSearched: true })
        return
      }

      // The site's own reruns record every unit they enter, from nothing, so its verdict reads exactly those beside its riders' baselines.
      state.entered = new Set()
      state.metadataEntered.clear()
      // A weighed site no rider reruns still rests on the baselines of the tests reaching it, which found nothing to tell apart, so the reads cover every reacher.
      const reachers = perFile.flatMap(({ reachers: each }) => each)
      const readsOfSite = (): { readUnits: string[]; readsHash: string } => {
        const readUnits = readUnitsOf(reachers, state.entered, state.metadataEntered)
        return { readUnits, readsHash: readsHashOfUnits(readUnits) }
      }
      // A site a file reached as its modules loaded takes effect only in a fresh load, so the riders whose own bodies reached it rerun first, and each such file then loads afresh with the site forced from the start.
      const loadFiles = collected.filter((_, at) => {
        const each = perFile[at]
        return each !== undefined && each.reachers.length > 0 && each.rawIds.includes(loadId)
      })
      if (loadFiles.length) {
        const bodied = perFile.flatMap(({ rawIds, riders: each }, at) => {
          const owner = collected[at]
          const bodyKeys = new Set(owner ? rawIds.flatMap((id) => owner.observed.passing.get(id)?.key ?? []) : [])
          return each.filter(({ key }) => bodyKeys.has(key))
        })
        switchOn()
        const bodyRiders = bodied.toSorted((left, right) => left.ticks - right.ticks || left.key.localeCompare(right.key))
        const bodyJudged = bodied.length ? await judge({ riders: bodyRiders, site: { key: site.key, answerSites }, isReachedUntold, isRedundantSearched }) : null
        state.forced.clear()
        state.site = -1
        let reruns = bodyJudged?.reruns ?? 0
        if (bodyJudged?.status === 'caught') {
          const { catcher, backup } = bodyJudged
          verdicts.push({ key: site.key, status: 'caught', catcher, backup, reruns, basis, owner: ownerOf(catcher ?? undefined), ...readsOfSite(), isReused: false, isBackupSearched: isRedundantSearched })
          return
        }

        const edges = present(currentEdgesOf().data)
        const freshCatchOf = async (owner: Collected): Promise<{ catcher: string; isTimedOut: boolean } | null> => {
          const eligible = new Set(riders.filter(({ key }) => fileOfKey.get(key) === owner).map(({ key }) => key))
          const [firstEligible] = eligible
          const forced = await forcedRunOf({ edges, filepath: owner.testFile.filepath, keys: new Set([site.key]), eligible, isHookBroken: isHookBrokenOf(owner.testFile), loadTicks: owner.loadTicks, ticksOf: owner.ticksOf })
          reruns += forced.reruns
          // A run whose module load failed ran no test, so the file's first rider stands as the catcher.
          const catcher = forced.catcher ?? firstEligible
          return forced.status === 'caught' && catcher !== undefined ? { catcher, isTimedOut: forced.isTimedOut } : null
        }
        const fresh = await firstInOrder(loadFiles, freshCatchOf)
        session.judgeSpeed.judge.reruns += reruns
        session.judgeSpeed.judge.sites += 1
        const freshBasis = fresh?.isTimedOut ? `timed-out:${basis}` : basis
        const freshCatcher = fresh?.catcher ?? null
        // A catch only a fresh load makes cannot be rerun in place, so its search for a second catcher is over before it starts.
        const freshVerdict = { key: site.key, status: fresh ? ('caught' as const) : ('survived' as const), catcher: freshCatcher, backup: null, reruns, basis: freshBasis }
        verdicts.push({ ...freshVerdict, owner: ownerOf(freshCatcher ?? riders[0]?.key), ...readsOfSite(), isReused: false, isBackupSearched: true })
        return
      }

      switchOn()
      const { isTimedOut, ...judged } = await judge({ riders, site: { key: site.key, answerSites }, isReachedUntold, isRedundantSearched })
      session.judgeSpeed.judge.reruns += judged.reruns
      session.judgeSpeed.judge.sites += 1
      state.forced.clear()
      state.site = -1
      // A verdict lives in its catcher's part or, where none caught it, its first rider's, so the merge reads each site's verdict once.
      // A timeout catch keeps a basis no later record computes, so the next record judges the site again.
      const verdict = { key: site.key, ...judged, basis: isTimedOut ? `timed-out:${basis}` : basis, owner: ownerOf(judged.catcher ?? riders[0]?.key), ...readsOfSite(), isReused: false, isBackupSearched: isRedundantSearched }
      // A test failing its rerun with nothing forced after this site's runs shows they broke its file's module state, so each file whose riders ran is probed by its catcher or its first rider.
      const ranTo = judged.catcher === null ? riders.length : riders.findIndex(({ key }) => key === judged.catcher) + 1
      const probes = new Map<Collected, Ran>()
      for (const rider of riders.slice(0, ranTo)) {
        const file = fileOfKey.get(rider.key)
        if (file && (!probes.has(file) || rider.key === judged.catcher)) probes.set(file, rider)
      }
      const breaking: Collected[] = []
      await eachInOrder([...probes], async ([file, probe]) => {
        if (!(await rerun(probe))) breaking.push(file)
      })
      if (!breaking.length) {
        verdicts.push(verdict)
        return
      }

      // A catch stands when its catcher was the first of its file to rerun, since that rerun began in sound state; otherwise one fresh run of each breaking file with the site forced judges it.
      const catcherFile = judged.catcher === null ? undefined : fileOfKey.get(judged.catcher)
      const isSound = judged.status === 'caught' && catcherFile !== undefined && riders.find((rider) => fileOfKey.get(rider.key) === catcherFile)?.key === judged.catcher
      if (isSound) verdicts.push(verdict)
      else {
        const edges = present(currentEdgesOf().data)
        let reruns = judged.reruns
        const freshCatchOf = async (owner: Collected): Promise<{ catcher: string; isTimedOut: boolean } | null> => {
          const eligible = new Set(riders.filter(({ key }) => fileOfKey.get(key) === owner).map(({ key }) => key))
          const [firstEligible] = eligible
          const forced = await forcedRunOf({ edges, filepath: owner.testFile.filepath, keys: new Set([site.key]), eligible, isHookBroken: isHookBrokenOf(owner.testFile), loadTicks: owner.loadTicks, ticksOf: owner.ticksOf })
          reruns += forced.reruns
          const catcher = forced.catcher ?? firstEligible
          return forced.status === 'caught' && catcher !== undefined ? { catcher, isTimedOut: forced.isTimedOut } : null
        }
        const fresh = await firstInOrder(breaking, freshCatchOf)
        session.judgeSpeed.judge.reruns += reruns - judged.reruns
        const freshBasis = fresh?.isTimedOut ? `timed-out:${basis}` : basis
        verdicts.push({ ...verdict, status: fresh ? 'caught' : 'survived', catcher: fresh?.catcher ?? null, backup: null, reruns, basis: freshBasis, owner: ownerOf(fresh?.catcher ?? riders[0]?.key) })
      }
      // A file that cannot load again, as one whose sources changed, leaves every later site its tests ride unjudged.
      await eachInOrder(breaking, async (owner) => {
        const { data: failure, error } = await safeAsync(() => reloadPassing({ testFile: owner.testFile, plan, passing: owner.observed.passing, isSuited: owner.observed.isSuited, loaded: owner.loaded }))
        if (error ?? failure) broken.add(owner)
      })
      passing = passingOf()
    }
    const broken = new Set<Collected | undefined>()
    // An unjudged site rests on nothing and reads nothing, so it is never reused.
    const siteUnjudgedOf = (key: string, owner: string | null): SiteVerdict => ({ key, status: 'unjudged', catcher: null, backup: null, reruns: 0, basis: '', owner, readUnits: [], readsHash: '', isReused: false, isBackupSearched: false })
    const changedSources = new Set(plan.files.filter(({ path, hash }) => hashOf(readJudgeSourceNullable(runner.config.root, path) ?? '') !== hash).map(({ path }) => path))
    // A site no test caught or rode lives in the part of the first file that loaded its source, one refused for a stale plan included, so every judged site keeps one verdict.
    // A file that failed before any test ran keeps its failing part but no verdicts, so the run reads as judging nothing there.
    const loaderOf = (path: string): string | null => collected.find(({ loaded, isLoadFailed }) => loaded.has(path) && !isLoadFailed)?.path ?? [...session.staleLoads].find(([, loaded]) => loaded.has(path))?.[0] ?? null
    await eachInOrder(mine, judgeSite)
    const judgedVerdicts = verdicts.flatMap(({ status, ...verdict }) => (status === 'load-time' ? [] : [{ ...verdict, status }]))
    currentEdgesOf().data?.setSiteVerdicts(judgedVerdicts)
    return verdicts
  }

  // A test file's observations once its baseline ran: what each suite hook and the file's load reached credited to the tests under them, the counters set to those credited observations, and which passing tests rerun, inside their suite hooks or plain, and hold steady.
  const observedOf = async (testFile: RunnerTestFile, isHookBroken: boolean, isRecording: boolean): Promise<Observed> => {
    const testsUnder = testsUnderOf(testFile)
    // Code that ran while the modules loaded is credited to every test whose baseline passed, as a failing one shows nothing about it.
    testsUnder.set(
      loadId,
      [...session.ran].filter(([, { passed }]) => passed).map(([id]) => id),
    )
    const raw = { hits: state.hits, reach: state.reach, repeats: state.repeats }
    setObservations(state, creditedOf(state.hits, testsUnder), creditedOf(state.reach, testsUnder))
    state.repeats = creditedOf(state.repeats, testsUnder)
    const infected = creditedOf(state.infected, testsUnder)
    const entries = creditedOf(state.entries, testsUnder)
    // A test failing its rerun with nothing forced would fail every site's rerun too, so it judges no site; one failing plain but passing inside its suite hooks reruns suited everywhere.
    const passing = new Map<string, Ran>()
    const rerunFailing: string[] = []
    // A test under suite hooks reruns inside them, since its body may read what they set up; one whose suite hooks cannot run twice falls back to its plain rerun.
    const isSuited = new Set<string>()
    // A test's step count holds only when two identical reruns with nothing forced agree on its ticks.
    const steady = new Set<string>()
    const passed = [...session.ran].filter(([, ran]) => ran.passed)
    // A record reruns nothing, so every test that passed counts as passing at once.
    if (isRecording) for (const [id, ran] of passed) passing.set(id, ran)
    // The reruns share the one counters state, so they run one at a time.
    const rerunUnforced = async ([id, ran]: [string, Ran]): Promise<void> => {
      // A suited rerun that meets a limit did work its baseline did not, so the plain reruns it falls back to, which skip its suite hooks, cannot make it steady.
      // A test in a file whose suite hooks failed on the baseline reruns plain, since a hook failing whatever any mutant does would read as a catch.
      const isSuiteable = ran.hasSuiteHooks && !isHookBroken
      const suitedFailure = isSuiteable ? await failureOf({ ...ran, fn: ran.suited }) : null
      const isSuitedPassing = isSuiteable && !suitedFailure
      // The hooks return only their first error and may catch the counters' stop, so the counters' own flag, read after every rerun, tells a limit met.
      const isSuitedLimitMet = isSuiteable && state.isLimitHit
      const chosen = isSuitedPassing ? { ...ran, fn: ran.suited } : ran
      if (!isSuitedPassing && !(await rerun(ran))) {
        rerunFailing.push(ran.key)
        return
      }

      if (isSuitedPassing) isSuited.add(ran.key)
      passing.set(id, chosen)
      // The steps a test states are its baseline's, so both reruns must match its baseline, each counted over its own part alone, as a suited rerun's suite hooks are outside the baseline's count.
      const ticks = ran.bodyTicks()
      const isFirstLimitMet = isSuitedLimitMet || state.isLimitHit
      const isSecondPassing = await rerun(chosen)
      const isLimitMet = isFirstLimitMet || state.isLimitHit
      if (isSecondPassing && ran.bodyTicks() === ticks && ticks === ran.ticks && !isLimitMet) steady.add(ran.key)
    }
    await eachInOrder(isRecording ? [] : passed, rerunUnforced)
    return { testsUnder, raw, infected, entries, passing, rerunFailing, isSuited, steady }
  }

  // Writes a test file's part of a record: its baseline, its captured calls, and the verdicts its last part held while the file and everything it read are unchanged.
  const recordFile = async (edges: JudgeFileEdges, testFile: RunnerTestFile): Promise<Error | null> => {
    const root = runner.config.root
    // The plan is read once per worker, so a source edited mid-run is judged against the plan the worker started with.
    session.plan ??= edges.getPlan({ withRewrites: false })
    const { plan } = session
    const file = relative(root, testFile.filepath)
    const unfound = refuseUnfound({ unfound: session.unfound, root, clearPart: () => edges.clearJudged(file) })
    if (unfound) return unfound
    const { error: metaError } = suiteJustificationsOf(file, testFile, isLiteralJustification)
    if (metaError) {
      edges.clearJudged(file)
      markRefusal(root)
      return metaError
    }

    const stale = refuseStale(edges, testFile, plan)
    if (stale) return stale
    const observed = await observedOf(testFile, isHookBrokenOf(testFile), true)
    const { hashOfPath } = (session.planReadIndexes ??= planReadIndexesOf(plan))
    const part = partOf({ testFile, path: file, observed, hashOfPath })
    // A record reruns nothing, so every test that passed counts as steady.
    const tests = part.tests.map((test) => ({ ...test, isSteady: true }))
    const previous = edges.getPartStampNullable(file)
    const previousReads = new Map(previous?.reads.map(({ path, hash }) => [path, hash]))
    const previousTests = new Map(previous?.tests.map(({ key, passed }) => [key, passed]))
    const isUnchanged =
      previous?.hash === part.hash &&
      previousReads.size === part.reads.length &&
      part.reads.every(({ path, hash }) => previousReads.get(path) === hash) &&
      previousTests.size === tests.length &&
      tests.every(({ key, passed }) => previousTests.get(key) === passed) &&
      previous.failure === part.failure
    // The judge wrote this part from the same file and reads with the steadiness it measured, which a record that reruns nothing cannot, so an unchanged part stands as the judge left it.
    if (isUnchanged) return null
    const generation = edges.getNextGeneration(file)
    const judged: Judged = { ...part, tests, sequence: { generation, units: [] }, verdicts: [], reused: 0 }
    edges.setJudged(judged, { calls: exportCallsOf(testFile, file), clearVerification: true, clearFailure: session.ran.size > 0 })
    return null
  }

  // The calls to exports a test file's run captured, each by the test that made it and the steps its path took.
  const exportCallsOf = (testFile: RunnerTestFile, file: string): CapturedPart['calls'] => {
    const plan = present(session.plan)
    const root = runner.config.root
    session.siteKeyOfPoint ??= new Map(plan.files.flatMap(({ path, points }) => points.map(({ index, decision }) => [index, pointKeyOf(path, decision)])))
    const { siteKeyOfPoint } = session
    // A call no test body made ran as the file loaded or in a suite's hooks, keyed by what the file names, since task ids change between records.
    const runKeys = runKeysOf(testFile, file)
    // A call's id is its place in the file's calls, which its children name as their parent.
    return state.calls.map(({ id: _id, test, stack, path, ...call }) => ({
      ...call,
      testKey: session.ran.get(test)?.key ?? entryAt(runKeys, test, `the run ${test}`),
      thrownAt: stack ? throwSiteOf({ stack, root }) : null,
      // The plan, written as each source loads, may not hold a point yet, whose side the record cannot name.
      steps: path.flatMap(([step, key, passes]) => {
        const siteKey = siteKeyOfPoint.get(Math.floor(key / 2))
        return siteKey ? [{ step, siteKey, side: key % 2 ? ('true' as const) : ('false' as const), passes }] : []
      }),
    }))
  }

  // A source this file's run loaded that no longer matches the plan was instrumented from other text, so no counter of this run can be read against the plan.
  // Every site its run loaded stays unjudged, which the next run judges, and the file fails naming the changed sources.
  const refuseStale = (edges: Pick<JudgeEdges, 'getNextGeneration' | 'setJudged'>, first: RunnerTestFile, plan: PlanInput): CrushError | null => {
    const root = runner.config.root
    const file = relative(root, first.filepath)
    const loaded = plan.files.filter(({ path }) => state.loaded.has(path))
    const changed = loaded.filter(({ path, hash }) => hashOf(readJudgeSource(root, path)) !== hash).map(({ path }) => path)
    if (!changed.length) return null
    session.staleLoads.set(file, new Set(state.loaded))
    // An unjudged verdict is never reused, so it rests on no riders and reads nothing.
    const generation = edges.getNextGeneration(file)
    const basis = basisOf({ rules, riders: [], isReachedUntold: false, reads: hashOf('') })
    const unjudgedOf = ({ key }: { key: string }): Judged['verdicts'][number] => ({ key, status: 'unjudged', catcher: null, backup: null, reruns: 0, basis, reads: { generation, count: 0 }, isReused: false, deferred: null })
    const verdicts = loaded.flatMap(({ switches, crushes }) => [...switches, ...crushes].map(unjudgedOf))
    const tests = [...session.ran.values()].map(({ key, passed, failure, steps, ticks, ns, answers, keeps, statedSteps, stepsReason }) => ({
      key,
      passed,
      failure,
      steps,
      ticks,
      ns,
      answers,
      keeps,
      statedSteps,
      stepsReason,
      isSteady: false,
    }))
    const reads = loaded.map(({ path, hash }) => ({ path, hash }))
    const refusal = new CrushError(changedDuringRunOf(changed))
    // A stale plan cannot name the sides this run's calls took, so the file keeps no calls, an earlier run's included.
    edges.setJudged(
      {
        file,
        hash: hashOf(readJudgeSource(root, file)),
        tests,
        hits: [],
        entered: [],
        verdicts,
        reads,
        reused: 0,
        rerunFailing: [],
        passes: [],
        outside: [],
        changed,
        assignees: [],
        sequence: { generation, units: [] },
        failure: refusal.message,
      },
      { calls: [], clearVerification: false, clearFailure: session.pass === 'record' && session.ran.size > 0 },
    )
    return refusal
  }

  // Loads one test file through Vitest's own loader without running its tests, so a plugin reads each test's meta and calls what the module exports.
  // Vitest's shared runner collects one file at a time, so a caller loads files in turn.
  const loadTestFile = async (file: string): Promise<Safe<LoadedTestFile>> => {
    const root = inject(rootProvideKey)
    const path = join(root, file)
    const { data: files, error: collectError } = await safeAsync(() => collectTests([path], runner))
    if (collectError) return { data: null, error: collectError }
    const loaded = itemAt(files, 0)
    const failure = runFailureOf(loaded)
    if (failure) return { data: null, error: new CrushError(failure) }
    // The module was just collected by the same Vitest loader, so importing it again loads nothing new.
    const { data: module, error: loadError } = await safeAsync(async (): Promise<unknown> => await runner.importFile(path, 'collect'))
    if (loadError) return { data: null, error: loadError }
    const tests = testsOf(loaded).map(({ name, meta }) => ({ name, meta }))
    return { data: { file, source: readJudgeSource(root, file), module, tests }, error: null }
  }

  // Loads each recorded test file whose source names a plugin's meta key, in turn, for that plugin's coordinator to read.
  const loadTestFilesDeclaring = async (metaKey: string): Promise<Safe<LoadedTestFile[]>> => {
    const { data: edges, error } = currentEdgesOf()
    if (error) return { data: null, error }
    const root = inject(rootProvideKey)
    const files: LoadedTestFile[] = []
    const loadDeclaring = async ({ file }: Judged): Promise<Error | null> => {
      if (!readJudgeSource(root, file).includes(metaKey)) return null
      const { data: loaded, error: loadError } = await loadTestFile(file)
      if (loadError) return loadError
      files.push(loaded)
      return null
    }
    const loadError = await firstInOrder(edges.getJudged({ withHits: false }), loadDeclaring)
    if (loadError) return { data: null, error: loadError }

    return { data: files, error: null }
  }

  // Reruns this file's passing tests with every candidate crush forced together, and when one fails, keeps the candidates one at a time in order, dropping each that a test fails with.
  const verifyFile = async (
    edges: Pick<JudgeEdges, 'getPlan' | 'clearVerified' | 'setVerified' | 'getPartIsAllReusedNullable' | 'getCheckedCandidatesNullable'>,
    first: RunnerTestFile,
    candidates: Candidate[],
    candidateHash: string,
  ): Promise<Error | null> => {
    const root = runner.config.root
    const file = relative(root, first.filepath)
    const unfound = refuseUnfound({ unfound: session.unfound, root, clearPart: () => edges.clearVerified(file) })
    if (unfound) return unfound
    // A file that failed before any test ran checked no set, so it names no candidates and the report leaves the collapse unverified.
    if (!session.ran.size && first.result?.state === 'fail') return edges.setVerified({ file, candidates: '', dropped: [] })
    // A file whose every verdict this record reused, checked last against these same candidates, would rerun its tests exactly as that check did, so its joint-check part stands.
    const isUnchanged = Boolean(edges.getPartIsAllReusedNullable(file)) && edges.getCheckedCandidatesNullable(file) === candidateHash
    if (isUnchanged) return null
    const passing = [...session.ran.values()].filter(({ passed }) => passed)
    // A candidate may sit in suite hook work, so a test under suite hooks reruns inside them.
    for (const ran of passing) if (ran.hasSuiteHooks) ran.fn = ran.suited
    // A forced crush changes only the code at its point, so only a test whose baseline reached that point can fail with it, as judging reruns only a site's riders.
    // Code a suite hook or the file's load reached is credited to the tests under it, as judging credits it.
    const testsUnder = testsUnderOf(first)
    testsUnder.set(
      loadId,
      [...session.ran].filter(([, { passed }]) => passed).map(([id]) => id),
    )
    const hits = creditedOf(state.hits, testsUnder)
    const repeats = creditedOf(state.repeats, testsUnder)
    const keyOfId = new Map([...session.ran].map(([id, { key }]) => [id, key]))
    const reachingKeysOf = (point: number): string[] => [...(hits.get(point * 2) ?? []), ...(hits.get(point * 2 + 1) ?? []), ...(repeats.get(point) ?? [])].flatMap((id) => keyOfId.get(id) ?? [])
    const allPoints = candidates.map(({ point }) => point)
    // The first test failing with the forced set, or null when every test passes, of the tests reaching the points checked.
    const failerOf = async (forced: Map<number, boolean | 'once'>, checked: readonly number[]): Promise<string | null> => {
      state.forced = forced
      const reaching = new Set(checked.flatMap(reachingKeysOf))
      const checking = passing.filter(({ key }) => reaching.has(key))
      // The forced crushes switch the one shared counters state, so tests rerun one at a time.
      const failingKeyOf = async (ran: Ran): Promise<string | null> => {
        session.judgeSpeed.verify.reruns += 1
        return (await rerun(ran)) ? null : ran.key
      }
      return await firstInOrder(checking, failingKeyOf)
    }

    const dropped: Verified['dropped'] = []
    // Whether every test passes with nothing forced, after dropping each candidate a test fails with once all are forced together.
    const checkedBaseline = async (): Promise<boolean> => {
      await using _strays = droppedStrays()
      // A test that fails with nothing forced cannot check any set, so the file names no candidates and the report leaves the collapse unverified.
      const isPassing = !(await failerOf(new Map(), allPoints))
      const wholeFailer = isPassing ? await failerOf(new Map(candidates.map(({ point, forced }) => [point, forced])), allPoints) : null
      if (wholeFailer) {
        const kept = new Map<number, boolean | 'once'>()
        // Each candidate is checked with the ones kept before it, one at a time; those already passed together, so only a test reaching the new one can fail.
        const keepOrDrop = async ({ key, point, forced }: Candidate): Promise<void> => {
          kept.set(point, forced)
          const failer = await failerOf(kept, [point])
          if (!failer) return
          kept.delete(point)
          dropped.push({ key, tests: [...new Set([failer, wholeFailer])] })
        }
        await eachInOrder(candidates, keepOrDrop)
      }

      state.forced = new Map()
      return isPassing
    }

    const isBaseline = await checkedBaseline()
    // A load-time candidate takes effect only when modules reload, so check the candidates this file kept together in a fresh run.
    // A load-time candidate stays only when that run's tests all pass; any failure, or a run that gives no verdict, holds every one of them back.
    const isLoadTime = ({ point }: (typeof candidates)[number]): boolean => [point * 2, point * 2 + 1].some((index) => state.hits.get(index)?.has(loadId)) || Boolean(state.repeats.get(point)?.has(loadId))
    const droppedKeys = new Set(dropped.map(({ key }) => key))
    const kept = candidates.filter(({ key }) => !droppedKeys.has(key))
    const loadTime = kept.filter(isLoadTime)
    const [firstPassing] = passing
    if (isBaseline && loadTime.length && firstPassing) {
      const forced = await forcedRunOf({
        edges,
        filepath: first.filepath,
        keys: new Set(kept.map(({ key }) => key)),
        eligible: new Set(passing.map(({ key }) => key)),
        isHookBroken: isHookBrokenOf(first),
        loadTicks: session.loadTicks,
        ticksOf: baselineTicksOf(),
      })
      session.judgeSpeed.verify.reruns += forced.reruns
      if (forced.status !== 'survived') for (const { key } of loadTime) dropped.push({ key, tests: [forced.catcher ?? firstPassing.key] })
    }

    const verified: Verified = { file, candidates: isBaseline ? candidateHash : '', dropped }
    return edges.setVerified(verified)
  }

  // Vitest puts its own senders in these two hooks once the runner is made, and each copies the tasks before it first waits.
  for (const hook of ['onCollected', 'onTaskUpdate']) {
    let send: unknown = Reflect.get(runner, hook)
    const sent = (...args: unknown[]): unknown => {
      const sender = send
      if (typeof sender !== 'function') return undefined
      const { data, error } = unreadBy((): unknown => Reflect.apply(sender, runner, args))
      if (error) thrownToVitest(error)
      return data
    }
    Object.defineProperty(runner, hook, {
      configurable: true,
      enumerable: true,
      get: () => (typeof send === 'function' ? sent : send),
      set: (value: unknown) => {
        send = value
      },
    })
  }

  return Object.assign(runner, { onBeforeCollect, onBeforeRunFiles, onBeforeRunSuite, onAfterRunSuite, onBeforeRunTask, onAfterRunTask, onAfterRunFiles })
}
