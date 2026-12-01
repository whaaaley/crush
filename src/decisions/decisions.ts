import { type Node, type Parsed, type Visit } from '../utils/ast.ts'
import type { Paths } from '../graph/cfg/paths.ts'
import { type Decision, type Probe, toolsOf } from './decide.ts'
import { forks } from './forks.decision.ts'
import { loops } from './loops.decision.ts'
import { shorts } from './shorts.decision.ts'
import { switches } from './switches.decision.ts'
import { throws } from './throws.decision.ts'
import { values } from './values.decision.ts'
import type { kinds } from './kinds.ts'

export { type Decision, type Sides } from './decide.ts'

// A decision the run observes, which every decision carrying a probe is.
export type Fork = Decision & { probe: Probe }

// The forks among a file's decisions, narrowed once here so no reader guards a probe it always has.
export const forksOf = (decisions: Decision[]): Fork[] => decisions.filter((decision): decision is Fork => decision.probe !== undefined)

export type DecisionKind = (typeof kinds)[number]['kind']

// The topic files the walk hands every node to, forks first so a test's chain is claimed before its links are visited.
const topics = [forks, shorts, switches, loops, throws, values]

const functionTypes: ReadonlySet<string> = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

// The name a function or class goes by: a declaration's own, else the binding or target it is written to, or the key it sits under, absent for an anonymous callback or a computed key.
const nameOf = (node: Node, parent: Node, source: string): string | undefined => {
  if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') return node.id?.name
  if (parent.type === 'VariableDeclarator') return parent.id.type === 'Identifier' ? parent.id.name : undefined
  if (parent.type === 'AssignmentExpression') return source.slice(parent.left.start, parent.left.end)
  const isKeyed = parent.type === 'Property' || parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition'
  return isKeyed && !parent.computed && (parent.key.type === 'Identifier' || parent.key.type === 'PrivateIdentifier') ? parent.key.name : undefined
}

const ownerTypes: ReadonlySet<string> = new Set([...functionTypes, 'ClassDeclaration', 'ClassExpression'])

// The owners holding an offset, outermost first, from the named functions and classes a walk saw.
type Owner = { start: number; end: number; name: string | undefined; isFunction: boolean }

// The path of named functions and classes holding an offset, outermost first, as `A.read`, so two of one name stay apart.
export const ownerAt = (owners: Owner[], start: number): string => {
  return owners
    .filter((owner) => owner.start < start && start < owner.end)
    .flatMap(({ name }) => (name ? [name] : []))
    .join('.')
}

// Hands each visit of a file's one walk to every topic, and once the walk has built the code paths, gives the file's decisions and the owners it saw.
export const decisionCollector = (source: string, comments: Parsed['comments']): { visit: (visit: Visit) => void; finish: (paths: Paths) => { decisions: Decision[]; owners: Owner[] } } => {
  const { tools, finish: resolve } = toolsOf(source, comments)
  const owners: Owner[] = []
  const visit = (each: Visit): void => {
    const { node, parent } = each
    if (ownerTypes.has(node.type)) owners.push({ start: node.start, end: node.end, name: nameOf(node, parent, source), isFunction: functionTypes.has(node.type) })
    for (const topic of topics) topic(each, tools)
  }

  const finish = (paths: Paths): { decisions: Decision[]; owners: Owner[] } => {
    const seen = new Map<string, number>()
    const decisions = resolve(paths).map((decision) => {
      const span = decision.probe ?? decision.node
      const owner = ownerAt(owners, decision.node.start)
      const fields = [decision.kind, owner, source.slice(span.start, span.end)]
      const base = JSON.stringify(fields)
      const occurrence = seen.get(base) ?? 0
      seen.set(base, occurrence + 1)
      // Only code inside a function runs under a case, and a `while (true)` loops on purpose, so neither is observed; a callback is observed where it is handed.
      const isInside = decision.kind === 'callback' || owners.some((owner) => owner.isFunction && owner.start < decision.node.start && decision.node.start < owner.end)
      const isEndless = decision.kind === 'while' && source.slice(span.start, span.end) === 'true'
      return Object.assign(decision, { id: JSON.stringify([...fields, occurrence]), owner, probe: isInside && !isEndless ? decision.probe : undefined })
    })
    return { decisions, owners }
  }

  return { visit, finish }
}
