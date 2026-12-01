import { hashOf } from '../record/record.operations.ts'
import { entryAt } from '../utils/lookup.ts'
import type { Justification, LocatedJustification } from './justify.schema.ts'

// A question as justifying reads it: its id, the source it sits in, and the sites it asks about.
type Justifiable = { id: string; file: string; sites: string[] }

type BasisInput = { question: Justifiable; sourceHashes: ReadonlyMap<string, string>; bases: ReadonlyMap<string, ReadonlySet<string>>; position?: string }

// A question's basis covers its source, its verdicts' reads, and the slot of a written justification.
export const basisOf = ({ question, sourceHashes, bases, position }: BasisInput): string => {
  const read = new Set(question.sites.flatMap((site) => [...(bases.get(site) ?? [])]))
  const source = entryAt(sourceHashes, question.file, `the hash of ${question.file}`)
  const digests = [...read].toSorted()
  return hashOf(JSON.stringify(position === undefined ? [source, digests] : [source, digests, position]))
}

type JustifiedInput = Omit<BasisInput, 'question' | 'position'> & { entries: (Justification & { path?: string; position?: string })[]; questions: Justifiable[] }

// An entry with the basis its question rests on now.
export type Judged = Justification & { position?: string; current: string }

// An entry that settles nothing, with why.
export type JustifyProblem = { id: string; problem: string }

type JustifiedOutput = { accepted: Judged[]; stale: Judged[]; problems: JustifyProblem[] }

// Each entry against the run: one naming no question crush asks is a problem, one whose basis is the question's basis now is accepted, and any other is stale and asks again until its basis is set to the one printed.
// The basis lives in the entry itself, so a fresh record never accepts an entry written against other code.
export const justifiedOf = ({ entries, questions, sourceHashes, bases }: JustifiedInput): JustifiedOutput => {
  const byId = new Map(questions.map((question) => [question.id, question]))
  const output: JustifiedOutput = { accepted: [], stale: [], problems: [] }
  for (const entry of entries) {
    const question = byId.get(entry.id)
    if (!question) {
      output.problems.push({ id: entry.id, problem: 'names no question crush asks, so remove this meta.justifies entry' })
      continue
    }

    const current = basisOf({ question, sourceHashes, bases, position: entry.position ?? entry.path })
    const judged = { ...entry, current }
    if (entry.basis === current) output.accepted.push(judged)
    else output.stale.push(judged)
  }

  return output
}

// Matches an entry's basis property, its key bare or quoted and its value `refresh` in any quote.
export const basisPropertyPattern = /(["']?basis["']?\s*:\s*)(["'`])refresh\2/

type RefreshInput = { source: string; id: string; basis: string }

// The test file's source with the `refresh` basis of the one entry naming the id set to the given one, or null when no such entry names it.
// The entry runs from the brace before the id's string to the brace after it, so a reason holding a brace before the basis ends it early.
export const refreshedSourceOf = ({ source, id, basis }: RefreshInput): string | null => {
  const at = [JSON.stringify(id), `'${id}'`, `\`${id}\``].map((literal) => source.indexOf(literal)).find((index) => index >= 0)
  if (at === undefined) return null
  const start = source.lastIndexOf('{', at)
  const end = source.indexOf('}', at)
  if (start < 0 || end < 0) return null
  const entry = source.slice(start, end)
  const match = basisPropertyPattern.exec(entry)
  if (!match) return null
  const [, key, quote] = match

  return source.slice(0, start) + entry.replace(basisPropertyPattern, `${key}${quote}${basis}${quote}`) + source.slice(end)
}

export const duplicateOf = (entries: LocatedJustification[]): { id: string; paths: [string, string] } | null => {
  const seen = new Map<string, string>()
  for (const { id, path } of entries) {
    const first = seen.get(id)
    if (first) return { id, paths: [first, path] }
    seen.set(id, path)
  }

  return null
}
