import type { TaskMeta } from 'vite-plus/test'
import { z } from 'zod'
import { locatedJustificationInput } from '../justify/justify.schema.ts'
import { forkSides, sides, statuses } from '../crush.tables.ts'
import { encodedQuestionIdLength } from '../questions/questions.schema.ts'

const offsetInput = z.number().int().nonnegative()

// One crush the joint check forces: its key, its decision's point, what it forces there, and the span its edits reach.
export const candidateInput = z.object({
  key: z.string().min(1).max(1_048_576),
  point: offsetInput,
  forced: z.union([z.boolean(), z.literal('once')]),
  start: offsetInput,
  edits: z.array(z.object({ start: offsetInput, end: offsetInput })).min(1),
})

// Every crush collapse may apply together, widest first, as the record's `candidates` hold them.
export type Candidate = z.infer<typeof candidateInput>

// The project root a command passes to its runner or report.
export const phaseRootInput = z.string().min(1).max(2048)

// Which tests crush may ask to remove: those carrying `meta.answers`, or all of them.
export const removableTestsInput = z.enum(['answers', 'all'])

export type RemovableTests = z.infer<typeof removableTestsInput>

// Whether the report asks each test's step questions.
export const stepsSettingInput = z.boolean()

// One held crush, as the record's `holds` keep it: what it rests on and the tests that held it.
export const holdInput = z.object({
  key: z.string().min(1).max(1_048_576),
  basis: z.string().min(1).max(128),
  tests: z.array(z.string().min(1).max(4096)),
})

// A crush held back, with what the hold rests on and the tests that failed with it, each a pillar a removal must keep.
export type Hold = z.infer<typeof holdInput>

const keyInput = z.string().min(1).max(1_048_576)

const testNameInput = z.object({
  groups: z.array(z.string()),
  title: z.string(),
  occurrence: z.number().int().positive().optional(),
})

export type TestName = z.infer<typeof testNameInput>

// One test as a test file's judged part keeps it: whether it passed, what failed it, what it cost, and the question it answers.
const judgedTestInput = z.object({
  key: keyInput,
  name: testNameInput.optional(),
  passed: z.boolean(),
  failure: z.string().max(65_536).nullable(),
  steps: z.number().int().nonnegative(),
  ticks: z.number().int().nonnegative(),
  ns: z.number().int().nonnegative(),
  answers: z.array(z.string().max(encodedQuestionIdLength)),
  keeps: z.string().max(4096).nullable(),
  // The count and reason the test's `{ meta: { steps, stepsReason } }` states, null where it states none.
  statedSteps: z.number().int().nonnegative().nullable(),
  stepsReason: z.string().max(4096).nullable(),
  // Whether two reruns with nothing forced agreed on the test's ticks, without which its step count holds on no run.
  isSteady: z.boolean(),
})

// One side of one site a test took.
const judgedHitInput = z.object({
  siteKey: keyInput,
  side: z.enum(sides),
  testKey: keyInput,
})

// A function of a source a test's baseline entered, by its unit key.
const judgedEntryInput = z.object({
  unit: keyInput,
  testKey: keyInput,
})

// How many times a test file's tests passed through one side of one fork.
const judgedPassesInput = z.object({
  siteKey: keyInput,
  side: z.enum(forkSides),
  passes: z.number().int().positive(),
})

// One site's verdict from a test file's tests, with the basis it was judged on, the units that basis read, and whether the record supplied it.
const judgedVerdictInput = z.object({
  key: keyInput,
  status: z.enum(statuses),
  catcher: keyInput.nullable(),
  backup: keyInput.nullable(),
  // How many tests reran against the site when it was judged, kept with a reused verdict as the cost it measured then.
  reruns: z.number().int().nonnegative(),
  basis: z.string().min(1).max(128),
  // The units the basis read: the first `count` of the file's read sequence of `generation`.
  reads: z.object({ generation: z.number().int().nonnegative(), count: z.number().int().nonnegative() }),
  readHash: z.string().optional(),
  isReused: z.boolean(),
  // The test file this one left the site to, since that file caught it last run, or null when this file judged it.
  deferred: keyInput.nullable(),
})

// One source a test file's run loaded, with the hash of the text it loaded.
const readInput = z.object({
  path: keyInput,
  hash: z.string().max(128),
})

// One test file's part of a run: its tests, the sides and sites each reached, each site's verdict from its tests, and the sources its run loaded.
export const judgedInput = z.object({
  file: keyInput,
  hash: z.string().min(1).max(128),
  tests: z.array(judgedTestInput),
  justifications: z.array(locatedJustificationInput).optional(),
  hits: z.array(judgedHitInput),
  // The functions of the sources each test whose baseline and unforced rerun passed entered, which show it called a function that returned before any site in it.
  entered: z.array(judgedEntryInput),
  verdicts: z.array(judgedVerdictInput),
  reads: z.array(readInput),
  reused: z.number().int().nonnegative(),
  // The tests that passed but failed their rerun with nothing forced, which judge no site.
  rerunFailing: z.array(keyInput),
  // How many times this file's tests passed through each fork side they took.
  passes: z.array(judgedPassesInput),
  // The project files this file's run loaded that crush leaves uninstrumented, where no step counts.
  outside: z.array(keyInput),
  // The sources this file's run loaded that changed during it, whose stale plan left every site of the part unjudged and its tests' steps unmeasured.
  changed: z.array(keyInput),
  // The exports this file's tests declare as explore properties, by name.
  properties: z.array(z.string().min(1)),
  // Why the file failed outside its tests, as a throwing suite hook, null when it did not, so a record whose file failed never passes.
  failure: z.string().max(65_536).nullable(),
  // The test file judging each source this file's run reached, as the run found it, so a partial record knows when that has moved.
  assignees: z.array(
    z.object({
      source: keyInput,
      assignee: keyInput,
    }),
  ),
  // The units this file's run entered, in the order first entered, under the generation its new verdicts read.
  sequence: z.object({ generation: z.number().int().nonnegative(), units: z.array(keyInput) }),
})

export type Judged = z.infer<typeof judgedInput>

// One crush a test file dropped from the joint check, with its pillars: the first test that failed with it, and the test that failed the whole set.
const droppedInput = z.object({
  key: keyInput,
  tests: z.array(keyInput),
})

// One test file's part of the joint check: the candidate set it checked, and the crushes it dropped to pass with the rest.
export const verifiedInput = z.object({
  file: keyInput,
  candidates: z.string().max(128),
  dropped: z.array(droppedInput),
})

export type Verified = z.infer<typeof verifiedInput>

// One test file as a plugin's coordinator loads it: its source, the module it exports, and each test's name and meta, with no test run.
export type LoadedTestFile = { file: string; source: string; module: unknown; tests: { name: string; meta: TaskMeta }[] }
