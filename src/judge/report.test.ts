import { relative, resolve, sep } from 'node:path'
import { z } from 'zod'
import { collapsedOf } from '../collapse/collapse.operations.ts'
import { describe, expect, inject, it } from 'vite-plus/test'
import { pathsOf } from '../graph/cfg/paths.ts'
import { certainReadsOf } from '../graph/symbols/reads.ts'
import { readJustifications } from '../justify/edges/load.ts'
import { refreshEntry } from '../justify/edges/refresh.fs.ts'
import { basisOf, justifiedOf, type JustifyProblem } from '../justify/justify.operations.ts'
import { answerChoicesOf, answerProblemsOf, findingCaughtOf, findingQuestionsOf, pathQuestionsOf, siteQuestionsOf, stepsQuestionsOf, testedPatternsOf, testQuestionsOf, unusedQuestionsOf } from '../questions/questions.operations.ts'
import { readJudgeEdges } from './edges/judge.edges.ts'
import { hasRefusal, readJudgeSourceNullable } from './edges/judge.fs.ts'
import { recordPathOf, questionsRelatedProvideKey, recordTestFilesProvideKey, removableTestsProvideKey, rootProvideKey, stepsProvideKey } from './edges/vitest.ts'
import {
  candidatesHashOf,
  dropsAgree,
  figuresOf,
  functionsOf,
  heldAfter,
  holdBasisOf,
  idleConversionsOf,
  judgedSitesOf,
  mergedOf,
  pointKeyOf,
  removableOf,
  ridingSidesOf,
  sideKeyOf,
  stalePartsOf,
  testLabelOf,
  unsettledTestsOf,
  verdictBasesOf,
} from './judge.operations.ts'
import { phaseRootInput, removableTestsInput, stepsSettingInput } from './judge.schema.ts'
import { testRootPattern } from './edges/reach.ts'
import { reachedFrom } from '../graph/symbols/symbols.ts'
import { fileKey } from '../graph/symbols/keys.ts'
import { hashOf, unitFieldsOf } from '../record/record.operations.ts'
import { parse } from '../utils/ast.ts'
import { entryAt, itemAt } from '../utils/lookup.ts'
import { noSplitsOf, uncomparedOf } from '../record/path-checks.operations.ts'
import { loopKinds } from '../decisions/kinds.ts'
import { refusedJudge } from './refusals.ts'

// Crush's results as tests: one per source and one for the project, each failing while questions stay open, with its figures and questions as annotations.
const root = phaseRootInput.parse(inject(rootProvideKey))
// A refused judge phase wrote no parts this run, so the report stops before reading the ones an earlier run left.
if (hasRefusal(root)) throw new Error(refusedJudge)
const recordPath = recordPathOf(root)
const opened = readJudgeEdges(recordPath)
if (opened.error) throw opened.error
using edges = opened.data
const stillWorking = await edges.settled()
if (stillWorking) throw stillWorking
const plan = edges.getPlan()
const runs = edges.getJudged({ withHits: true })
const testFiles = inject(recordTestFilesProvideKey)
const currentHashOf = (path: string): string | null => {
  const source = readJudgeSourceNullable(root, path)
  return source === null ? null : hashOf(source)
}
const stale = stalePartsOf({ parts: runs, testFiles, hashOf: currentHashOf })
const merged = mergedOf(runs.map(({ verdicts }) => verdicts))
const statusOf = new Map([...merged].map(([key, { status }]) => [key, status]))

// The joint check: every test file reran its tests with the candidates forced together, dropping any a test failed with.
// Collapse applies only candidates no file dropped, and calls itself verified once every file checked this set and all dropped the same crushes, since each file's last passing step then ran exactly the applied set.
const candidates = edges.getCandidates()
const candidatesHash = candidatesHashOf(candidates)
const checks = edges.getVerified().filter(({ candidates: checked }) => checked === candidatesHash)
const drops = checks.flatMap((check) => check.dropped)
const dropped = new Set(drops.map(({ key }) => key))
// The holds rest on the basis merge chose candidates under; a different one now means a source changed mid-run, which leaves the run unverified.
const { data: basis } = edges.getMergeBasis()
const isCurrent = holdBasisOf({ sources: plan.files, tests: runs }) === basis
const checkedFiles = new Set(checks.map(({ file }) => file))
const isVerified = runs.every(({ file }) => checkedFiles.has(file)) && dropsAgree(checks) && isCurrent
const falling = new Set(candidates.filter(({ key }) => !dropped.has(key)).map(({ key }) => key))
const liveSources = new Map<string, string>()
const liveSourceOf = (path: string): string | undefined => {
  const cached = liveSources.get(path)
  if (cached !== undefined) return cached
  const source = readJudgeSourceNullable(root, path)
  if (source === null) return undefined
  liveSources.set(path, source)
  return source
}
const isLive = ({ path, hash }: { path: string; hash: string }): boolean => {
  const source = liveSourceOf(path)
  return source !== undefined && hashOf(source) === hash
}
const isLiveVerified = isVerified && (!falling.size || [...plan.files, ...plan.tests].every(isLive))

// Each source's collapse, from the candidates no file dropped; one it refuses or backs off was verified only alongside it, so it is held back too and the next run verifies exactly what is applied.
const collapses = new Map(
  plan.files.flatMap(({ path, hash, crushes }) => {
    const fallen = crushes.filter(({ key }) => falling.has(key))
    if (!fallen.length) return []
    const source = liveSourceOf(path)
    if (source === undefined || hashOf(source) !== hash) return []
    const collapse = collapsedOf({ path, source, fallen: fallen.map(({ edits, dedents }) => ({ edits, dedents })) })
    const left = [...collapse.clashed, ...collapse.broken].map((index) => itemAt(fallen, index).key)
    return [[path, { source, collapse, left }] as const]
  }),
)

// A hold may rest on a partner crush in any source and on any test, so it lifts once any source or test file changes.
// A crush collapse left out has no test holding it, since its text, not a test, keeps it standing.
const holding = [...drops, ...[...collapses.values()].flatMap(({ left }) => left.map((key) => ({ key, tests: [] })))]
const heldNow = basis === null ? [] : heldAfter(edges.getHolds(), holding, statusOf, () => basis)
const heldKeys = new Set(heldNow.map(({ key }) => key))
const isAnyLeft = [...collapses.values()].some(({ left }) => left.length > 0)

// The fork points some test took a side of, so a span whose loop ran once still asks for a second pass rather than whether it runs.
const takenPoints = new Set(runs.flatMap(({ hits }) => hits.filter(({ side }) => side === 'true' || side === 'false').map(({ siteKey }) => siteKey)))
const covered = new Map(merged)
const observed = new Set(runs.flatMap(({ hits }) => hits.map(({ siteKey, side }) => sideKeyOf(siteKey, side))))
for (const { path, switches, crushes } of plan.files) {
  for (const { key } of switches) {
    if (!covered.has(key) && observed.has(sideKeyOf(key, 'reached'))) covered.set(key, { key, status: 'unjudged', catcher: null, backup: null })
  }

  for (const crush of crushes) {
    const point = pointKeyOf(path, crush.decision)
    if (!covered.has(crush.key) && ridingSidesOf(crush).some((side) => observed.has(sideKeyOf(point, side)))) covered.set(crush.key, { key: crush.key, status: 'unjudged', catcher: null, backup: null })
  }
}

const sites = judgedSitesOf(plan.files, covered)
const idleKeys = idleConversionsOf(sites, runs)
const judged = siteQuestionsOf(sites, new Set([...heldKeys, ...idleKeys]), takenPoints, functionsOf(plan.files, runs))
// The plan step's graph asks of each file, export and function nothing reaches, a test's own code aside.
const reachNodes = edges.getReachNodes()
const plannedTests = new Set(plan.tests.map(({ path }) => path))
const exportCalls = edges.getExportCalls()
const passingTests = new Set(runs.flatMap(({ tests }) => tests.filter(({ passed }) => passed).map(({ key }) => key)))
// Reads are found in the source as it is, so only one still as planned tells of the calls the record kept.
const askedFiles = new Set(reachNodes.filter(({ ask }) => ask === 'test').map(({ file }) => file))
const certainReads = plan.files.flatMap(({ path, hash }) => {
  if (!askedFiles.has(path) || !isLive({ path, hash })) return []
  const { data: parsed } = parse(liveSourceOf(path) ?? '', path)
  const { data: paths } = parsed ? pathsOf(parsed) : { data: null }
  return paths ? certainReadsOf(path, paths) : []
})
const unused = unusedQuestionsOf(
  reachNodes.filter(({ file }) => !plannedTests.has(file) && !testRootPattern.test(file)),
  testedPatternsOf({ nodes: reachNodes, edges: edges.getReachEdges(), certain: certainReads, calls: exportCalls, passing: passingTests }),
)
const plannedHashOf = new Map([...plan.files, ...plan.tests].map(({ path, hash }) => [path, hash]))
const currentFindings = edges.getFindings().filter(({ file, sourceHash }) => plannedHashOf.get(file) === sourceHash)
const findingQuestions = findingQuestionsOf(currentFindings)
// The fork points that test a loop, which no-split never asks of, by the same key a call's steps name their site with.
const loopSites = new Set(plan.files.flatMap(({ path, points }) => points.filter(({ kind }) => loopKinds.has(kind)).map(({ decision }) => pointKeyOf(path, decision))))
const pathFindingsOf = (): ReturnType<typeof pathQuestionsOf> => {
  const locations = new Map(plan.files.flatMap(({ path, crushes }) => crushes.map(({ decision, code, line }) => [pointKeyOf(path, decision), { file: path, code, line }] as const)))
  const uncompared = uncomparedOf(exportCalls)
  return pathQuestionsOf(
    noSplitsOf(exportCalls, loopSites).flatMap(({ exportKey, siteKey }) => {
      const location = locations.get(siteKey)
      const [file, name] = unitFieldsOf(exportKey)
      return location?.file === file ? [{ ...location, siteKey, function: name, uncompared: uncompared.get(exportKey) ?? 0 }] : []
    }),
  )
}
const pathQuestions = pathFindingsOf()
const all = [...judged.all, ...unused.all, ...findingQuestions, ...pathQuestions]

// A justification answers its question without a test while it carries the basis the question rests on now: its source's text and every file its verdicts read.
// The basis is written in the entry, so an edit to any of those files asks the question again, whatever the record holds, until the entry's basis is set to the one printed.
const { data: entries, error: justifyError } = readJustifications(runs)
if (justifyError) throw justifyError
const sourceHashes = new Map(plan.files.map(({ path, hash }) => [path, hash]))
const bases = verdictBasesOf(runs)
const justified = justifiedOf({ entries, questions: all, sourceHashes, bases })
// An entry whose basis reads `refresh` takes the printed basis into its test file and stands from this run on.
const refreshProblems: JustifyProblem[] = []
const refreshedIds = new Set<string>()
for (const { id, basis, position, current } of justified.stale) {
  if (basis !== 'refresh') continue
  const failure = position ? refreshEntry({ root, id, position, basis: current }) : 'has no position, so set its basis by hand'
  if (failure) refreshProblems.push({ id, problem: failure })
  else refreshedIds.add(id)
}
const acceptedEntries = [...justified.accepted, ...justified.stale.filter(({ id }) => refreshedIds.has(id))]
const staleEntries = justified.stale.filter(({ id }) => !refreshedIds.has(id))
const acceptedIds = new Set(acceptedEntries.map(({ id }) => id))
const staleIds = new Set(staleEntries.map(({ id }) => id))
const asked = [...judged.openWith(acceptedIds), ...unused.open, ...findingQuestions, ...pathQuestions]
const open = asked.filter(({ id }) => !acceptedIds.has(id))
const acceptedQuestions = asked.filter(({ id }) => acceptedIds.has(id))
const reasonOf = new Map([...acceptedEntries, ...staleEntries].map(({ id, reason }) => [id, reason]))
const positions = new Map(entries.map(({ id, position, path }) => [id, position ?? path]))
const basisFor = (question: (typeof all)[number]): string => basisOf({ question, sourceHashes, bases, position: positions.get(question.id) })
// An entry for a question a test or an edit already closed settles nothing, so it is asked to go.
// A question that another open one stands for is still live, since it is asked once that one closes, so its own entry is kept.
const liveIds = new Set([...judged.openWith(new Set(judged.all.map(({ id }) => id))), ...unused.open, ...findingQuestions, ...pathQuestions].map(({ id }) => id))
const justifyProblems = [...justified.problems, ...refreshProblems, ...[...acceptedEntries, ...staleEntries].filter(({ id }) => !liveIds.has(id)).map(({ id }) => ({ id, problem: 'justifies a question no longer open, so remove it' }))]

// Which tests caught each site and which reached it, read from every file's run, for checking each test's answer.
const caughtBy = new Map<string, Set<string>>()
const reachedBy = new Map<string, Set<string>>()
const note = (into: Map<string, Set<string>>, key: string, test: string): void => {
  into.set(key, (into.get(key) ?? new Set()).add(test))
}

const crushesByDecision = Map.groupBy(
  plan.files.flatMap((file) => file.crushes.flatMap((crush) => ridingSidesOf(crush).map((side) => ({ key: crush.key, riding: sideKeyOf(pointKeyOf(file.path, crush.decision), side) })))),
  (crush) => crush.riding,
)
for (const run of runs) {
  for (const verdict of run.verdicts) {
    for (const test of [verdict.catcher, verdict.backup]) if (test) note(caughtBy, verdict.key, test)
  }

  for (const hit of run.hits) {
    if (hit.side === 'reached') note(reachedBy, hit.siteKey, hit.testKey)
    for (const crush of crushesByDecision.get(sideKeyOf(hit.siteKey, hit.side)) ?? []) note(reachedBy, crush.key, hit.testKey)
  }
}

// A catch in any part counts, even when another test supplied the merged verdict.
const catchingTests = new Set(caughtBy.values().flatMap((catchers) => catchers.values()))

// A test answers a finding by throwing from its site, or by calling its property, in its own baseline.
const properties = new Set(currentFindings.flatMap(({ key, kind }) => (kind === 'property' ? [key] : [])))
for (const [key, tests] of findingCaughtOf({ calls: exportCalls, properties })) for (const test of tests) note(caughtBy, key, test)

const answers = runs.flatMap(({ file, tests }) => tests.flatMap(({ key, answers: ids }) => ids.map((id) => ({ test: key, id, file }))))
// A test answering a graph question reaches its node from the test's own file through the graph.
const graphIds = new Set(unused.all.map(({ id }) => id))
const graphAnswers = answers.filter(({ id }) => graphIds.has(id))
const answerFiles = new Map(answers.map(({ test, file }) => [test, file]))
const answerReach = new Map(reachedBy)
const graphOutOf = (): Map<string, string[]> => new Map([...Map.groupBy(edges.getReachEdges(), ({ fromKey }) => fromKey)].map(([from, edges]) => [from, edges.map(({ toKey }) => toKey)]))
let graphOut: ReturnType<typeof graphOutOf> | undefined
const pathArgs = z.array(z.string()).parse(inject(questionsRelatedProvideKey))
const paths = pathArgs.map((path) => relative(root, resolve(root, path)))
const visibleFiles = (): ReadonlySet<string> | null => {
  if (!paths.length || paths.includes('')) return null
  const matching = reachNodes.filter(({ file }) => paths.some((path) => file === path || file.startsWith(path + sep))).map(({ key }) => key)
  const reached = reachedFrom((graphOut ??= graphOutOf()), matching)
  return new Set(reachNodes.filter(({ key }) => reached.has(key)).map(({ file }) => file))
}

const visible = visibleFiles()
const isVisible = (file: string): boolean => visible === null || visible.has(file)
const noteGraphReach = (claims: { test: string }[]): void => {
  if (!claims.length || !graphIds.size) return
  const out = (graphOut ??= graphOutOf())
  for (const [file, tests] of Map.groupBy(claims, ({ test }) => fileKey(entryAt(answerFiles, test, 'the file of an answering test')))) {
    for (const key of reachedFrom(out, [file])) for (const { test } of tests) note(answerReach, key, test)
  }
}

noteGraphReach(graphAnswers)
const evidence = { caughtBy, reachedBy: answerReach, enteredFor: judged.enteredFor }
const problems = answerProblemsOf(answers, all, evidence)
noteGraphReach(problems)
const refusedChoices = answerChoicesOf(new Set(problems.map(({ test }) => test)), all, evidence)

// A test that holds nothing up is asked to go only once the run is verified and no source it reaches has an open question, since each answer there can move which test catches what.
const unsettledTests = unsettledTestsOf({ reach: reachedBy, fileOfSite: new Map(sites.map(({ key, file }) => [key, file])), openFiles: new Set(open.map(({ file }) => file)) })
const tests = runs.flatMap((run) => run.tests)
const names = new Map(runs.flatMap(({ file, tests: ran }) => ran.flatMap(({ key, name }) => (name ? [[key, { file, ...name }] as const] : []))))
const labelOf = (key: string): string => {
  const name = names.get(key)
  return name ? testLabelOf(name) : key
}
// A part a stale plan refused measured neither its tests' steps nor their reach, so its tests are asked nothing until the next run judges them.
const measured = runs.filter(({ changed }) => !changed.length)
const measuredTests = new Set(measured.flatMap(({ tests: ran }) => ran.map(({ key }) => key)))
const removableTests = removableTestsInput.parse(inject(removableTestsProvideKey))
// A test reading an exported pattern counts as reaching it, so a removal keeps one test reading each pattern.
const keyOfLabel = new Map([...names].map(([key, name]) => [testLabelOf(name), key]))
const readers = reachNodes.flatMap(({ key, patternTests }) => (patternTests ? patternTests.split('\n').map((reader) => ({ key, reader })) : []))
const patternReaders = [...Map.groupBy(readers, ({ key }) => key)].map(([key, each]) => [key, new Set(each.flatMap(({ reader }) => keyOfLabel.get(reader) ?? []))] as const)
const removalReach = new Map([...reachedBy, ...patternReaders])
// A reader the graph names only by its file, a hook or a case table, could be any of its tests, so none of that file's tests is asked to go.
const shieldedFiles = new Set(readers.filter(({ reader }) => !keyOfLabel.has(reader)).map(({ reader }) => reader))
const isAskable = ({ key }: { key: string }): boolean => measuredTests.has(key) && !unsettledTests.has(key) && !shieldedFiles.has(names.get(key)?.file ?? '')
const removable = isLiveVerified && !isAnyLeft ? removableOf({ tests, reach: removalReach, verdicts: merged, holds: heldNow, liveQuestions: new Set(all.map(({ id }) => id)), catchingTests, removableTests }).filter(isAskable) : []
const testQuestions = testQuestionsOf(removable, names)
// Each passing test's steps against the count it states, read from every test file's last run the record keeps, a partial record's untouched files included.
const outsideOf = new Map(runs.flatMap(({ tests: ran, outside }) => ran.map(({ key }) => [key, outside] as const)))
const counted = measured.flatMap(({ tests: ran }) => {
  return ran.flatMap(({ key, passed, steps, statedSteps, stepsReason, isSteady }) => {
    const name = names.get(key)
    return passed && name ? [{ ...name, key, steps, statedSteps, stepsReason, isSteady, outside: outsideOf.get(key) ?? [] }] : []
  })
})
const testMetaQuestions = stepsSettingInput.parse(inject(stepsProvideKey)) ? stepsQuestionsOf(counted) : []
const justifiedSites = new Set([...idleKeys, ...acceptedQuestions.flatMap(({ sites: keys }) => keys)])
// Every fork side some test took, read once for every file's figures, since the hits are most of the record.
const taken = new Set(runs.flatMap(({ hits }) => hits.filter(({ side }) => side === 'true' || side === 'false').map(({ siteKey, side }) => sideKeyOf(siteKey, side))))

// A file's or the project's figures: its open questions with any asked of the project's tests, then cov, the score and behavior cov.
const figureLineOf = (paths: ReadonlySet<string>, testsAsked: number): string => {
  const points = plan.files.filter(({ path }) => paths.has(path)).flatMap(({ path, points: each }) => each.map(({ decision, kind }) => ({ key: pointKeyOf(path, decision), kind })))
  const mine = sites.filter(({ file }) => paths.has(file))
  const questions = open.filter(({ file }) => paths.has(file)).length + testsAsked
  const justifiedCount = acceptedQuestions.filter(({ file }) => paths.has(file)).length
  return `${questions} questions · ${justifiedCount} justified · ${figuresOf({ points, taken, sites: mine, justified: justifiedSites })}`
}

describe('crush', () => {
  for (const { path, crushes } of plan.files) {
    if (!isVisible(path)) continue
    it(path, async ({ annotate, task }) => {
      await annotate(figureLineOf(new Set([path]), 0), 'figures')
      const mine = open.filter(({ file }) => file === path)
      if (mine.length) task.meta.crushOpenIn = path
      for (const [index, question] of mine.filter(({ id }) => !staleIds.has(id)).entries()) {
        // oxlint-disable-next-line no-await-in-loop -- Vitest records an annotation only once its runner call resolves, so concurrent ones can land out of order
        await annotate(`${index + 1}. ${path}:${question.line}  ${question.ask}\n   id: ${question.id}\n   basis: ${basisFor(question)}\n   ${question.answers.join('\n   ')}`, question.kind)
      }

      // A justification whose basis moved is reported apart from new questions, since its reason may still hold and needs only a refresh.
      for (const question of mine.filter(({ id }) => staleIds.has(id))) {
        // oxlint-disable-next-line no-await-in-loop -- Vitest records an annotation only once its runner call resolves, so concurrent ones can land out of order
        await annotate(
          `${path}:${question.line}  ${question.ask}\n   id: ${question.id}\n   basis: ${basisFor(question)}\n   justified as "${reasonOf.get(question.id)}", but its basis changed since: answer it, or set its basis to refresh once the reason still holds`,
          'justification',
        )
      }

      // oxlint-disable-next-line no-await-in-loop -- Vitest records an annotation only once its runner call resolves, so concurrent ones can land out of order
      for (const question of acceptedQuestions.filter(({ file }) => file === path)) await annotate(`${path}:${question.line}  ${question.ask}\n   id: ${question.id}\n   reason: ${reasonOf.get(question.id)}`, 'justified')
      // Collapse applies every crush that fell, so the agent sees the smaller program a yes to each crush question leaves.
      const kept = collapses.get(path)
      if (kept) {
        const { source, collapse } = kept
        const holds = crushes.filter(({ key }) => heldKeys.has(key)).length
        // Every file was checked with the one global set forced, so a crush any collapse left out leaves every file unverified.
        const isFileVerified = isLiveVerified && !isAnyLeft
        await annotate(
          `collapsing its fallen crushes applies ${collapse.applied.length}, drops ${collapse.covered.length} gone with another, refuses ${collapse.clashed.length} clashing, backs off ${collapse.broken.length} that would not parse and holds back ${holds} a test failed with together or collapse left out, ${source.length} characters become ${collapse.source.length}, ${isFileVerified ? 'verified against every test' : 'not yet verified, so the next run checks it'}`,
          'collapse',
        )
        await annotate(collapse.source, 'collapsed source')
      }

      expect(
        mine.map(({ id }) => id),
        `${mine.length} questions open in ${path}`,
      ).toEqual([])
    })
  }

  it('project', async ({ annotate, task }) => {
    const shownStale = stale.filter(({ file }) => isVisible(file))
    const shown = open.filter(({ file }) => isVisible(file))
    const isQuestionVisible = ({ id }: { id: string }): boolean => visible === null || visible.has(decodeURIComponent(id.split('|')[1] ?? ''))
    const shownTests = testQuestions.filter(isQuestionVisible)
    const shownMeta = testMetaQuestions.filter(isQuestionVisible)
    const shownProblems = problems.filter(({ test }) => isVisible(answerFiles.get(test) ?? ''))
    const shownJustifications = justifyProblems.filter(isQuestionVisible)
    const shownRuns = runs.filter(({ file }) => isVisible(file))
    await annotate(figureLineOf(new Set(plan.files.map(({ path }) => path).filter(isVisible)), shownMeta.length + shownStale.length), 'figures')
    // A file crush plans no sites in, as one nothing gates or one nothing reaches, has no test of its own, so the project's test asks for it.
    const plannedPaths = new Set(plan.files.map(({ path }) => path))
    for (const [index, question] of shown.filter(({ file }) => !plannedPaths.has(file)).entries()) {
      // oxlint-disable-next-line no-await-in-loop -- Vitest records an annotation only once its runner call resolves, so concurrent ones can land out of order
      await annotate(`${index + 1}. ${question.file}:${question.line}  ${question.ask}\n   id: ${question.id}\n   ${question.answers.join('\n   ')}`, question.kind)
    }

    // oxlint-disable-next-line no-await-in-loop -- Vitest records an annotation only once its runner call resolves, so concurrent ones can land out of order
    for (const key of shownRuns.flatMap(({ rerunFailing }) => rerunFailing)) await annotate(`${key} passes only its first run, so it judges nothing and the sites only it reaches read as unreached`, 'rerun')
    for (const { file, verdicts: judged, changed } of shownRuns) {
      const unjudged = judged.filter(({ status }) => status === 'unjudged').length
      // A stale plan refuses its file before any site is judged, so every unjudged site of such a part is the changed sources' doing, never a mutant's.
      const reason = changed.length ? `${changed.join(', ')} changed during the run, so the next run judges them` : 'no test could judge them, as when a mutant left the module state broken or only unsteady tests reached them'
      // oxlint-disable-next-line no-await-in-loop -- Vitest records an annotation only once its runner call resolves, so concurrent ones can land out of order
      if (unjudged) await annotate(`${unjudged} sites in ${file} are unjudged, since ${reason}`, 'unjudged')
    }

    for (const { test, id, problem } of shownProblems) {
      const choices = refusedChoices.get(test) ?? []
      // oxlint-disable-next-line no-await-in-loop -- Vitest records an annotation only once its runner call resolves, so concurrent ones can land out of order
      await annotate([`${labelOf(test)} answers ${id}, but ${problem}`, ...choices].join('\n   '), 'answer')
    }
    for (const { file, changes } of shownStale) {
      const reasons = changes.map(({ path, reason }) => `${reason} ${path}`).join(', ')
      const by = `'./${file.replaceAll("'", "'\\''")}'`
      // oxlint-disable-next-line no-await-in-loop -- Vitest records an annotation only once its runner call resolves, so concurrent ones can land out of order
      await annotate(`${file}: ${reasons}. Run \`vp run record:related ${by}\`.`, 'stale')
    }
    // oxlint-disable-next-line no-await-in-loop -- Vitest records an annotation only once its runner call resolves, so concurrent ones can land out of order
    for (const [index, question] of shownTests.entries()) await annotate(`${index + 1}. ${question.ask}\n   id: ${question.id}\n   ${question.answers.join('\n   ')}`, 'test')
    // oxlint-disable-next-line no-await-in-loop -- Vitest records an annotation only once its runner call resolves, so concurrent ones can land out of order
    for (const [index, question] of shownMeta.entries()) await annotate(`${index + 1}. ${question.ask}\n   id: ${question.id}\n   ${question.answers.join('\n   ')}`, question.kind)
    // oxlint-disable-next-line no-await-in-loop -- Vitest records an annotation only once its runner call resolves, so concurrent ones can land out of order
    for (const problem of shownJustifications) await annotate(`a justification of ${problem.id} ${problem.problem}`, 'justify')
    const failing = shownRuns.flatMap(({ tests: ran }) => ran.filter(({ passed }) => !passed).map(({ key }) => key))
    for (const { file, failure, rerunFailing } of shownRuns) {
      if (failure !== null) failing.push(`${file}: ${failure}`)
      // A test failing its rerun judges no site it reaches, so it holds the report back as a failing baseline does.
      for (const key of rerunFailing) failing.push(`${key}: fails when rerun with nothing changed`)
    }
    const questions = shown.length + shownTests.length + shownMeta.length + shownStale.length
    task.meta.crushOpen = questions
    expect({ questions, answers: shownProblems.length, justifications: shownJustifications.length, failing }).toEqual({
      questions: 0,
      answers: 0,
      justifications: 0,
      failing: [],
    })
  })
})
