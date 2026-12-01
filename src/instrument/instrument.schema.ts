import { z } from 'zod'
import { mutatorNames } from '../mutators/mutator.names.ts'

// The mutators left off unless a project turns them on.
export const offMutatorNames = ['ThrownCall', 'OddNumber', 'ShortIteration', 'EmptyDestructuring', 'UnboundCall', 'Disposal', 'YieldValue', 'SyncIteration', 'PrivateBrand'] as const

// A call or property name, or a pattern whose `*` stands for any run of characters, capped as a short name.
const namePatternInput = z.string().min(1).max(256)

// Which mutants a project's record makes: the mutators it leaves out, whether outcome mutants run, and the calls and properties whose code gets no site or crush.
export const mutationSettingsInput = z.object({
  excludedMutators: z.array(z.enum(mutatorNames)).default([...offMutatorNames]),
  outcomes: z.boolean().default(true),
  excludedCalls: z.array(namePatternInput).default([]),
  excludedProps: z.array(namePatternInput).default([]),
})

export type MutationSettings = z.infer<typeof mutationSettingsInput>

// A path the plan names, capped as a path.
const pathInput = z.string().max(2048)

// Code the plan carries, or a key built from it, which can span a whole function, so it is capped at what one source can hold.
const codeInput = z.string().max(1_048_576)

const indexInput = z.number().int().nonnegative()

// One fork counter: its index and the decision it counts the sides of.
const pointInput = z.object({
  index: indexInput,
  decision: codeInput,
  kind: z.string().min(1).max(64),
})

// One mutator site's switch: its index, its stable key, and the code it swaps.
const switchInput = z.object({
  index: indexInput,
  key: codeInput,
  mutator: z.string().min(1).max(64),
  owner: z.string().max(256),
  code: codeInput,
  replacement: codeInput,
  start: indexInput,
  line: indexInput,
})

// One change a crush makes to the source at its original offsets.
const editInput = z.object({
  start: indexInput,
  end: indexInput,
  text: codeInput,
})

// Lines a crush's edits leave too deep, and the columns to take off them.
const dedentInput = z.object({
  start: indexInput,
  end: indexInput,
  by: indexInput,
})

const forcedEffectInput = z.object({
  code: codeInput,
  kind: z.enum(['short', 'logicalAssign']),
  always: z.boolean(),
})

export type ForcedEffect = z.infer<typeof forcedEffectInput>

// One crush site, judged by forcing its decision's point, as the removal it names leaves that point.
// `once` lets a loop take at most one pass, the removal of its repeat side.
// `skips` marks a crush whose forced point is never read though reading it did work, which every test reaching the point then misses.
const crushInput = z.object({
  key: codeInput,
  crush: z.string().min(1).max(64),
  decision: codeInput,
  side: z.string().min(1).max(64),
  point: indexInput,
  start: indexInput,
  end: indexInput,
  forced: z.union([z.boolean(), z.literal('once')]),
  skips: z.boolean(),
  forcedEffect: forcedEffectInput.optional(),
  owner: z.string().max(256),
  code: codeInput,
  edits: z.array(editInput),
  dedents: z.array(dedentInput),
  line: indexInput,
})

// One unit a verdict rests on: a file's top level, named '', or one of its functions, with the hash of its own text.
const unitInput = z.object({
  index: indexInput,
  name: z.string().max(256),
  hash: z.string().min(1).max(128),
})

// One source file's part of the plan: the source's hash, every counter, switch and crush its instrumented code answers to, and its units.
export const planFileInput = z.object({
  path: pathInput,
  hash: z.string().min(1).max(128),
  points: z.array(pointInput),
  switches: z.array(switchInput),
  crushes: z.array(crushInput),
  units: z.array(unitInput),
  // The sites planning left out: those the settings exclude, and those repeating another site or a crush.
  left: z.object({ excluded: indexInput, overlap: indexInput }),
})

// One test file's part of the plan: its hash and its units, each test's body among them, which marks itself entered but is never mutated.
const planTestInput = z.object({
  path: pathInput,
  hash: z.string().min(1).max(128),
  metadataHash: z.string().optional(),
  units: z.array(unitInput),
})

const planInput = z.object({
  files: z.array(planFileInput),
  tests: z.array(planTestInput),
})

export type PointInput = z.infer<typeof pointInput>
export type SwitchInput = z.infer<typeof switchInput>
export type CrushInput = z.infer<typeof crushInput>
export type UnitInput = z.infer<typeof unitInput>
export type PlanFileInput = z.infer<typeof planFileInput>
export type PlanTestInput = z.infer<typeof planTestInput>
export type PlanInput = z.infer<typeof planInput>
