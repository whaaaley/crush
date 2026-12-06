import { sql } from 'drizzle-orm'
import { type AnySQLiteColumn, type CheckBuilder, check, index, integer, primaryKey, sqliteTableCreator, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { crushNames } from './crushes/crush.names.ts'
import { kinds } from './decisions/kinds.ts'
import type { LocatedJustification } from './justify/justify.schema.ts'
import { mutatorNames, pluginMutatorName } from './mutators/mutator.names.ts'
import type { TestName } from './judge/judge.schema.ts'
import type { ForcedEffect } from './instrument/instrument.schema.ts'

// The values each enum column holds, which its check constraint and any zod schema both build from.
export const forkSides = ['true', 'false'] as const
export const sides = ['true', 'false', 'repeat', 'case', 'default', 'absent', 'present', 'reached'] as const
// An unjudged site was reached after a mutant left the module state broken or under a plan a changed source made stale, so no rerun there could be trusted.
export const statuses = ['caught', 'survived', 'unjudged', 'unreached'] as const
export const forcings = ['true', 'false', 'once'] as const
const decisionKinds = kinds.map(({ kind }) => kind)
export const reachKinds = ['file', 'export', 'binding', 'function'] as const
export const reachAsks = ['none', 'remove', 'unexport', 'test', 'tests'] as const
export const callOutcomes = ['returned', 'threw', 'promised'] as const
// The judge command's passes, each of which every shard ends before any shard starts the next.
export const judgePasses = ['plan', 'judge', 'parts', 'merge', 'verify'] as const

// Drizzle 1.0 sets column casing per table builder, so property names become snake_case columns.
const sqliteTable = sqliteTableCreator((name) => name, 'snake_case')

const enumConstraint = (name: string, column: AnySQLiteColumn, values: readonly string[]): CheckBuilder => {
  const formattedValues = `'${values.join("', '")}'`
  return check(name, sql`${column} in (${sql.raw(formattedValues)})`)
}

// One row: the record version, so a record of another version is deleted and rebuilt, never migrated.
export const meta = sqliteTable('meta', {
  version: text().primaryKey(),
  createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
})

// Every site and fork point the plan names, by an id each row about it references, so its long key is stored once.
// A plan row never outlives its site, since `setPlan` deletes every plan row with its source before it deletes a site, so plan rows reference sites without a cascade.
// A plan drops the sites it no longer names, and their hits, verdicts, candidates and holds go with them.
export const sites = sqliteTable('sites', {
  id: integer().primaryKey(),
  siteKey: text().notNull().unique(),
})

// Each source the plugin planned, in the path order its counters are numbered in.
export const sources = sqliteTable('sources', {
  id: integer().primaryKey(),
  path: text().notNull().unique(),
  hash: text().notNull(),
  // The sites planning left out of the source: those the settings exclude, and those repeating another site or a crush.
  excluded: integer().notNull(),
  overlap: integer().notNull(),
})

// Each fork counter of a planned source.
export const planPoints = sqliteTable('plan_points', {
  id: integer().primaryKey(),
  source: integer().notNull().references(() => sources.id, { onDelete: 'cascade' }),
  site: integer().notNull().references(() => sites.id),
  counter: integer().notNull(),
  decision: text().notNull(),
  kind: text().notNull(),
}, (table) => [
  enumConstraint('plan_points_kind_check', table.kind, decisionKinds),

  uniqueIndex('plan_points_source_counter_unique').on(table.source, table.counter),
  index('plan_points_site_idx').on(table.site),
])

// Each mutator switch of a planned source.
export const planSwitches = sqliteTable('plan_switches', {
  id: integer().primaryKey(),
  source: integer().notNull().references(() => sources.id, { onDelete: 'cascade' }),
  site: integer().notNull().references(() => sites.id),
  counter: integer().notNull(),
  mutator: text().notNull(),
  owner: text().notNull(),
  code: text().notNull(),
  replacement: text().notNull(),
  startAt: integer().notNull(),
  line: integer().notNull(),
}, (table) => [
  enumConstraint('plan_switches_mutator_check', table.mutator, [...mutatorNames, pluginMutatorName]),

  index('plan_switches_source_idx').on(table.source),
  uniqueIndex('plan_switches_site_unique').on(table.site),
])

// Each crush site of a planned source.
export const planCrushes = sqliteTable('plan_crushes', {
  id: integer().primaryKey(),
  source: integer().notNull().references(() => sources.id, { onDelete: 'cascade' }),
  site: integer().notNull().references(() => sites.id),
  crush: text().notNull(),
  decision: text().notNull(),
  side: text({ enum: sides }).notNull(),
  point: integer().notNull(),
  startAt: integer().notNull(),
  endAt: integer().notNull(),
  forced: text({ enum: forcings }).notNull(),
  skips: integer({ mode: 'boolean' }).notNull(),
  forcedEffect: text({ mode: 'json' }).$type<ForcedEffect>(),
  owner: text().notNull(),
  code: text().notNull(),
  line: integer().notNull(),
}, (table) => [
  enumConstraint('plan_crushes_crush_check', table.crush, crushNames),
  enumConstraint('plan_crushes_side_check', table.side, sides),
  enumConstraint('plan_crushes_forced_check', table.forced, forcings),

  index('plan_crushes_source_idx').on(table.source),
  uniqueIndex('plan_crushes_site_unique').on(table.site),
])

// Each edit a planned crush makes at the source's original offsets.
export const planCrushEdits = sqliteTable('plan_crush_edits', {
  id: integer().primaryKey(),
  crush: integer().notNull().references(() => planCrushes.id, { onDelete: 'cascade' }),
  startAt: integer().notNull(),
  endAt: integer().notNull(),
  replacement: text().notNull(),
}, (table) => [
  index('plan_crush_edits_crush_idx').on(table.crush),
])

// Each dedent a planned crush's edits leave: the lines it spans and the columns it takes off them.
export const planCrushDedents = sqliteTable('plan_crush_dedents', {
  id: integer().primaryKey(),
  crush: integer().notNull().references(() => planCrushes.id, { onDelete: 'cascade' }),
  startAt: integer().notNull(),
  endAt: integer().notNull(),
  width: integer().notNull(),
}, (table) => [
  index('plan_crush_dedents_crush_idx').on(table.crush),
])

// Each test file the plugin planned, which marks its functions entered but is never mutated.
export const planTests = sqliteTable('plan_tests', {
  path: text().primaryKey(),
  hash: text().notNull(),
  metadataHash: text(),
})

// Each planned file's instrumented code under the key of the whole plan it came from, so a record of an unchanged project serves the code without planning again.
export const planCodes = sqliteTable('plan_codes', {
  path: text().primaryKey(),
  planKey: text().notNull(),
  hash: text().notNull(),
  code: text().notNull(),
})

// Each unit of a planned source or test file, by the counter its entry mark answers to: its top level, named '', or one of its functions, with the hash of its own text.
export const planUnits = sqliteTable('plan_units', {
  counter: integer().primaryKey(),
  path: text().notNull(),
  name: text().notNull(),
  hash: text().notNull(),
})

// The units one test file's run entered, in the order first entered, under the generation of the run that entered them; a verdict reads a first stretch of one generation.
// The file is named by path, as a saved-as-it-goes verdict names it before its part exists, and a part's write removes every generation its verdicts no longer read.
export const readSequences = sqliteTable('read_sequences', {
  testFile: text().notNull(),
  generation: integer().notNull(),
  position: integer().notNull(),
  unit: text().notNull(),
}, (table) => [
  primaryKey({ columns: [table.testFile, table.generation, table.position] }),
])

// Each test file still working in a phase, which the next phase waits on.
export const working = sqliteTable('working', {
  name: text().primaryKey(),
})

// Each shard of the judge command that ended a pass, with why it failed, so the other shards wait for it and stop with its failure.
export const passesEnded = sqliteTable('passes_ended', {
  pass: text({ enum: judgePasses }).notNull(),
  shard: integer().notNull(),
  failure: text(),
}, (table) => [
  enumConstraint('passes_ended_pass_check', table.pass, judgePasses),

  primaryKey({ columns: [table.pass, table.shard] }),
])

// Each test file its worker last judged: its hash, the basis of staleness and verdict reuse, and how many verdicts it reused.
export const testFiles = sqliteTable('test_files', {
  id: integer().primaryKey(),
  path: text().notNull().unique(),
  hash: text().notNull(),
  reused: integer().notNull(),
  // Why the file failed outside its tests.
  failure: text(),
  justifications: text({ mode: 'json' }).$type<LocatedJustification[]>(),
})

// Each source a test file's last run loaded, with the hash of the text it loaded, so a partial record reruns that file once any of them changed.
export const testFileReads = sqliteTable('test_file_reads', {
  testFile: integer().notNull().references(() => testFiles.id, { onDelete: 'cascade' }),
  path: text().notNull(),
  hash: text().notNull(),
}, (table) => [
  primaryKey({ columns: [table.testFile, table.path] }),
])

// The test file judging each source a test file's last run reached, as that run found it, which a partial record compares with the assignment now.
export const partAssignees = sqliteTable('part_assignees', {
  testFile: integer().notNull().references(() => testFiles.id, { onDelete: 'cascade' }),
  source: text().notNull(),
  assignee: text().notNull(),
}, (table) => [
  primaryKey({ columns: [table.testFile, table.source] }),
])

// Each site's one verdict from every test file's riders, with the basis it rests on, which a later judge reuses while the basis holds.
export const siteVerdicts = sqliteTable('site_verdicts', {
  site: integer().primaryKey().references(() => sites.id, { onDelete: 'cascade' }),
  status: text({ enum: statuses }).notNull(),
  catcherKey: text(),
  backupKey: text(),
  reruns: integer().notNull(),
  basisHash: text().notNull(),
  // The test file whose part holds the verdict, its catcher's or, where none caught it, its first rider's, or null for a site no test reached.
  ownerFile: text(),
  // Every function and source top level the verdict's reruns and its riders' baselines read, by unit key, and the hash of their text when it was judged, so an edit to any other code keeps it.
  readUnits: text().notNull(),
  readsHash: text().notNull(),
  // Whether this run reused the verdict rather than judging it, which its part reports.
  isReused: integer({ mode: 'boolean' }).notNull(),
  // Whether the backups command searched a caught verdict's other groups for a backup, so a missing one means none rather than not yet looked for.
  isBackupSearched: integer({ mode: 'boolean' }).notNull(),
}, (table) => [enumConstraint('site_verdicts_status_check', table.status, statuses)])

// Each test's baseline run, by its file and the titles Vitest names it by.
export const testRuns = sqliteTable('test_runs', {
  id: integer().primaryKey(),
  testFile: integer().notNull().references(() => testFiles.id, { onDelete: 'cascade' }),
  testKey: text().notNull().unique(),
  name: text({ mode: 'json' }).$type<TestName>(),
  passed: integer({ mode: 'boolean' }).notNull(),
  failure: text(),
  steps: integer().notNull(),
  // The count and reason the test's `{ meta: { steps, stepsReason } }` states, null where it states none.
  statedSteps: integer(),
  stepsReason: text(),
  // Whether two of the test's reruns with nothing forced did the same work, which a step count needs to hold.
  isSteady: integer({ mode: 'boolean' }).notNull(),
  ticks: integer().notNull(),
  ns: integer().notNull(),
  answers: text(),
  keeps: text(),
  // Whether a test that passed failed its rerun with nothing forced, so it judges no site.
  rerunFailed: integer({ mode: 'boolean' }).notNull(),
}, (table) => [
  index('test_runs_test_file_idx').on(table.testFile),
])

// Which test took which side of which site, keyed test first so a part's rewrite deletes its hits by the one key it keeps.
// The site holds no foreign key, since one would need a second index on the largest table, so `setPlan` deletes a dropped site's hits itself.
export const hits = sqliteTable('hits', {
  test: integer().notNull().references(() => testRuns.id, { onDelete: 'cascade' }),
  site: integer().notNull(),
  side: text({ enum: sides }).notNull(),
}, (table) => [
  enumConstraint('hits_side_check', table.side, sides),

  primaryKey({ columns: [table.test, table.site, table.side] }),
])

// Which test's baseline entered which function of a source, by its unit key, keyed test first as hits are, so a part's rewrite deletes them with its tests.
export const entries = sqliteTable('entries', {
  test: integer().notNull().references(() => testRuns.id, { onDelete: 'cascade' }),
  unit: text().notNull(),
}, (table) => [
  primaryKey({ columns: [table.test, table.unit] }),
])

// Each site's verdict from one test file's tests under the basis it was judged on, reused while the basis holds.
// Its catcher and backup are tests of its own file, whose rewrite or removal deletes the verdict with them, so neither needs a cascade.
export const verdicts = sqliteTable('verdicts', {
  testFile: integer().notNull().references(() => testFiles.id, { onDelete: 'cascade' }),
  site: integer().notNull().references(() => sites.id, { onDelete: 'cascade' }),
  status: text({ enum: statuses }).notNull(),
  catcher: integer().references(() => testRuns.id),
  backup: integer().references(() => testRuns.id),
  // How many tests reran against the site when it was judged, the cost a reused verdict saves.
  reruns: integer().notNull(),
  basisHash: text().notNull(),
  readHash: text(),
  // The units the basis read: the first `read_count` of the file's read sequence of `read_generation`.
  readGeneration: integer().notNull(),
  readCount: integer().notNull(),
  // Whether the run took the verdict from the record rather than judging it again.
  isReused: integer({ mode: 'boolean' }).notNull(),
  // The test file this one left the site to, since that file caught it last run; such a verdict reads as unreached and the merge leaves it out.
  deferredTo: text(),
}, (table) => [
  enumConstraint('verdicts_status_check', table.status, statuses),

  primaryKey({ columns: [table.testFile, table.site] }),
  index('verdicts_site_idx').on(table.site),
  index('verdicts_catcher_idx').on(table.catcher),
  index('verdicts_backup_idx').on(table.backup),
])

// How many times one test file's tests passed through each side of a fork, which ranks the hottest sides.
export const sidePasses = sqliteTable('side_passes', {
  testFile: integer().notNull().references(() => testFiles.id, { onDelete: 'cascade' }),
  site: integer().notNull().references(() => sites.id, { onDelete: 'cascade' }),
  side: text({ enum: forkSides }).notNull(),
  passes: integer().notNull(),
}, (table) => [
  enumConstraint('side_passes_side_check', table.side, forkSides),

  primaryKey({ columns: [table.testFile, table.site, table.side] }),
  index('side_passes_site_idx').on(table.site),
])

// Each project file a test file's run loaded that crush leaves uninstrumented, where no step counts.
export const testFileOutside = sqliteTable('test_file_outside', {
  testFile: integer().notNull().references(() => testFiles.id, { onDelete: 'cascade' }),
  path: text().notNull(),
}, (table) => [
  primaryKey({ columns: [table.testFile, table.path] }),
])

// Each property a test file's tests declare for explore, by the export name its `meta.explores` gives, which a clean record reads to credit an answer to it.
export const testFileProperties = sqliteTable('test_file_properties', {
  testFile: integer().notNull().references(() => testFiles.id, { onDelete: 'cascade' }),
  name: text().notNull(),
}, (table) => [
  primaryKey({ columns: [table.testFile, table.name] }),
])

// Each source a test file's run loaded that changed during it, whose stale plan left the file's sites unjudged.
export const testFileChanged = sqliteTable('test_file_changed', {
  testFile: integer().notNull().references(() => testFiles.id, { onDelete: 'cascade' }),
  path: text().notNull(),
}, (table) => [
  primaryKey({ columns: [table.testFile, table.path] }),
])

// Each test file's part of the joint check: the hash of the candidate set it checked.
export const verifiedFiles = sqliteTable('verified_files', {
  testFile: integer().primaryKey().references(() => testFiles.id, { onDelete: 'cascade' }),
  candidatesHash: text().notNull(),
})

// Each crush a verified file dropped from the joint check.
export const verifiedDrops = sqliteTable('verified_drops', {
  id: integer().primaryKey(),
  testFile: integer().notNull().references(() => verifiedFiles.testFile, { onDelete: 'cascade' }),
  site: integer().notNull().references(() => sites.id, { onDelete: 'cascade' }),
}, (table) => [
  index('verified_drops_test_file_idx').on(table.testFile),
  index('verified_drops_site_idx').on(table.site),
])

// Each test that failed with a dropped crush, a pillar a removal must keep.
export const verifiedDropTests = sqliteTable('verified_drop_tests', {
  id: integer().primaryKey(),
  dropped: integer().notNull().references(() => verifiedDrops.id, { onDelete: 'cascade' }),
  test: integer().notNull().references(() => testRuns.id, { onDelete: 'cascade' }),
}, (table) => [
  index('verified_drop_tests_dropped_idx').on(table.dropped),
  index('verified_drop_tests_test_idx').on(table.test),
])

// Each crush the merge names for collapse to apply together, widest first.
export const candidates = sqliteTable('candidates', {
  id: integer().primaryKey(),
  site: integer().notNull().references(() => sites.id, { onDelete: 'cascade' }),
  point: integer().notNull(),
  forced: text({ enum: forcings }).notNull(),
  startAt: integer().notNull(),
}, (table) => [
  enumConstraint('candidates_forced_check', table.forced, forcings),

  uniqueIndex('candidates_site_unique').on(table.site),
])

// Each span a candidate's edits reach.
export const candidateEdits = sqliteTable('candidate_edits', {
  id: integer().primaryKey(),
  candidate: integer().notNull().references(() => candidates.id, { onDelete: 'cascade' }),
  startAt: integer().notNull(),
  endAt: integer().notNull(),
}, (table) => [
  index('candidate_edits_candidate_idx').on(table.candidate),
])

// One row: the basis the merge chose candidates under, which the report rests its holds on.
export const mergeBasis = sqliteTable('merge_basis', {
  hash: text().primaryKey(),
})

// What the last judge that finished cleanly judged: crush's rules, the plan's files and tests by hash, and the test files it ran, as one hash.
// Writing any test file's part clears it, so a judge finding it unchanged knows no part, source or setting moved since, and judges nothing again.
export const judgedState = sqliteTable('judged_state', {
  hash: text().primaryKey(),
  // Whether a whole record has run every test file since and kept each part as that judge wrote it, which only a rerun of every baseline can show.
  isRecorded: integer({ mode: 'boolean' }).notNull(),
})

// Each crush held back, with what the hold rests on.
export const holds = sqliteTable('holds', {
  site: integer().primaryKey().references(() => sites.id, { onDelete: 'cascade' }),
  basisHash: text().notNull(),
})

// Each test that held a crush back, by key, since a pillar outlives the run that named it while its file's test runs are rewritten.
export const holdTests = sqliteTable('hold_tests', {
  id: integer().primaryKey(),
  site: integer().notNull().references(() => holds.site, { onDelete: 'cascade' }),
  testKey: text().notNull(),
}, (table) => [
  index('hold_tests_site_idx').on(table.site),
])

// Each file, export, binding and function of the whole-project graph the plan step built, whether its file parsed, what the report asks of it, the imports a removal of it leaves unread, for code only tests reach the tests that go with it and those that only drop it, and for an exported pattern the tests that read it.
export const reachNodes = sqliteTable('reach_nodes', {
  nodeKey: text().primaryKey(),
  file: text().notNull(),
  kind: text({ enum: reachKinds }).notNull(),
  name: text().notNull(),
  line: integer().notNull(),
  parsed: integer({ mode: 'boolean' }).notNull(),
  ask: text({ enum: reachAsks }).notNull(),
  alongside: text().notNull(),
  onlyTests: text().notNull(),
  sharedTests: text().notNull(),
  unnamedTests: text().notNull(),
  patternTests: text().notNull(),
}, (table) => [
  enumConstraint('reach_nodes_kind_check', table.kind, reachKinds),
  enumConstraint('reach_nodes_ask_check', table.ask, reachAsks),
])

// Each load, read or call from one graph node to another, keyed from first, which the report walks from a test file to check the test's answer.
export const reachEdges = sqliteTable('reach_edges', {
  fromKey: text().notNull().references(() => reachNodes.nodeKey, { onDelete: 'cascade' }),
  toKey: text().notNull().references(() => reachNodes.nodeKey, { onDelete: 'cascade' }),
}, (table) => [
  primaryKey({ columns: [table.fromKey, table.toKey] }),
  index('reach_edges_to_key_idx').on(table.toKey),
])

export const findingKinds = ['throw', 'property'] as const

// When explore last ran each export or property and how long it spent, which orders the next budget and leaves the rest of the cap to the throw-only pass.
export const exploreRuns = sqliteTable('explore_runs', {
  targetKey: text().primaryKey(),
  ms: integer().notNull(),
  exploredAt: integer({ mode: 'timestamp_ms' }).notNull(),
  // Why the target's search stopped short, as a call past its tick limit, null for a search that ran its course.
  stopped: text(),
})

// Each finding: a throw site no test covered, or a property a varied input failed, with the input that showed it and where to ask.
export const exploreFindings = sqliteTable('explore_findings', {
  findingKey: text().notNull(),
  kind: text({ enum: findingKinds }).notNull(),
  file: text().notNull(),
  line: integer().notNull(),
  function: text().notNull(),
  input: text().notNull(),
  // The export or property whose explore found it, whose next explore replaces it; two targets reaching one site each keep their own row.
  target: text().notNull(),
  // The hash of the file the finding asks at when explore found it, so an edit to that file drops the finding until an explore finds it again.
  sourceHash: text().notNull(),
  // The plugin that saved it, which its question names, so another plugin's findings are asked of apart from explore's own.
  plugin: text().notNull().default('explore'),
}, (table) => [
  enumConstraint('explore_findings_kind_check', table.kind, findingKinds),
  primaryKey({ columns: [table.plugin, table.target, table.findingKey] }),
])

// Each call a test file's baseline made to an exported function, up to the counters' limit per test and export, in the order the calls began: the test that made it, the kept call it ran inside and how many it ran under, its arguments, how it ended and with what, and where a throw came from.
// Arguments and result are JSON, each value no JSON could hold, as a callback or a class instance, tagged uncloned; a null `parent` and `depth` 0 mark a call straight from the test.
export const exportCalls = sqliteTable('export_calls', {
  id: integer().primaryKey(),
  testFile: integer().notNull().references(() => testFiles.id, { onDelete: 'cascade' }),
  position: integer().notNull(),
  exportKey: text().notNull(),
  testKey: text().notNull(),
  parent: integer().references((): AnySQLiteColumn => exportCalls.id, { onDelete: 'cascade' }),
  depth: integer().notNull(),
  args: text().notNull(),
  outcome: text({ enum: callOutcomes }).notNull(),
  result: text().notNull(),
  // A throw's first frame in the project as `path:line`, null for a call that threw nothing or none from the project.
  thrownAt: text(),
  isPathCut: integer({ mode: 'boolean' }).notNull(),
}, (table) => [
  enumConstraint('export_calls_outcome_check', table.outcome, callOutcomes),

  uniqueIndex('export_calls_test_file_position_unique').on(table.testFile, table.position),
  index('export_calls_export_key_idx').on(table.exportKey),
  index('export_calls_parent_idx').on(table.parent),
])

// Each step one captured call took itself, numbered in its file's one sequence of steps: a fork side, and how many times running it was taken there.
// A step inside a call the call made belongs to that call alone, so a call's whole path is its own steps merged with its descendants' by step.
export const exportCallSteps = sqliteTable('export_call_steps', {
  call: integer().notNull().references(() => exportCalls.id, { onDelete: 'cascade' }),
  step: integer().notNull(),
  site: integer().notNull().references(() => sites.id, { onDelete: 'cascade' }),
  side: text({ enum: forkSides }).notNull(),
  passes: integer().notNull(),
}, (table) => [
  enumConstraint('export_call_steps_side_check', table.side, forkSides),

  primaryKey({ columns: [table.call, table.step] }),
  index('export_call_steps_site_idx').on(table.site),
])
