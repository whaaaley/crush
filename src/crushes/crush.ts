import type { Fork } from '../decisions/decisions.ts'
import type { Node, Parsed } from '../utils/ast.ts'
import type { Shape } from './fold.ts'

// One change of the source at its original offsets: the span it takes out and the text it leaves there.
export type Edit = { start: number; end: number; text: string }

// Lines an unwrapped block leaves one level too deep, each starting inside the span, and how many columns to take off them.
export type Dedent = { start: number; end: number; by: number }

// What a removal leaves its decision's point doing at run time: always one side, or a loop let through one pass per entry.
export type Forced = boolean | 'once'

// One place a crush can remove a side of a decision.
// `start` and `end` span the code the question names; `forced` is the removal as the counters judge it, and `edits` the same removal as the smaller program reads.
export type Site = { decision: string; start: number; end: number; side: string; forced: Forced; edits: Edit[]; dedents: Dedent[] }

// What every crush reads: the source, its parsed tree, the forks the catalog found in it, and each node's place in the tree.
export type CrushInput = { source: string; parsed: Parsed; forks: Fork[]; shape: Shape }

// A kind of removal over the decisions of the kinds it names, each site carrying the id of the decision it removes a side of.
export type Crush = { name: string; decisionKinds: readonly string[]; sitesIn: (input: CrushInput) => Site[] }

// The forks of a crush's kinds, so no crush walks the tree to find a fork on its own.
export const forksFor = (crush: Pick<Crush, 'decisionKinds'>, forks: Fork[]): Fork[] => forks.filter((fork) => crush.decisionKinds.includes(fork.kind))

// A site whose removal is one span replaced, the shape of every removal that folds nothing around it.
export const replaced = (decision: Fork, side: string, forced: Forced, span: Pick<Node, 'start' | 'end'>, text: string): Site => ({
  decision: decision.id,
  start: span.start,
  end: span.end,
  side,
  forced,
  edits: [{ start: span.start, end: span.end, text }],
  dedents: [],
})
