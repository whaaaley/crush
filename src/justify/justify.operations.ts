import { hashOf } from '../record/record.operations.ts'
import { type Node, parse, walk } from '../utils/ast.ts'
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

type RefreshInput = { source: string; path: string; id: string; basis: string }

// A string written as a quoted literal or a template with no substitutions, the two forms an entry's id and basis take.
const textOf = (node: Node): string | null => {
  if (node.type === 'Literal') return typeof node.value === 'string' ? node.value : null
  if (node.type !== 'TemplateLiteral' || node.expressions.length) return null
  const [quasi] = node.quasis

  return quasi ? quasi.value.cooked : null
}

const keyOf = (node: Node): string | null => (node.type === 'Identifier' ? node.name : textOf(node))

// The test file's source with the `refresh` basis of the one entry naming the id set to the given one, or null when no such entry names it.
// The entry is found in the parsed source as an element of a call's `meta.justifies` array, so braces or basis text inside a string, or a fixture shaped like an entry, never move it.
export const refreshedSourceOf = ({ source, path, id, basis }: RefreshInput): string | null => {
  const { data: parsed, error } = parse(source, path)
  if (error) return null
  const spans: { start: number; end: number }[] = []
  walk(parsed.program, ({ node, parent, ancestors }) => {
    if (node.type !== 'ObjectExpression' || parent.type !== 'ArrayExpression') return
    const holder = ancestors.at(-2)
    const meta = ancestors.at(-4)
    if (holder?.type !== 'Property' || keyOf(holder.key) !== 'justifies') return
    if (meta?.type !== 'Property' || keyOf(meta.key) !== 'meta') return
    if (ancestors.at(-6)?.type !== 'CallExpression') return
    const values = new Map(node.properties.flatMap((property) => (property.type === 'Property' && !property.computed ? [[keyOf(property.key), property.value] as const] : [])))
    const named = values.get('id')
    const held = values.get('basis')
    if (named && held && textOf(named) === id && textOf(held) === 'refresh') spans.push(held)
  })
  // Two entries naming one id leave the one to write unknown, so neither is written.
  const [span, second] = spans
  if (!span || second) return null

  return source.slice(0, span.start + 1) + basis + source.slice(span.end - 1)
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
