import { type Node, parseSync, type Program, visitorKeys } from 'oxc-parser'
import { type CrushError, failed } from './errors.ts'
import { itemAt, valueAt } from './lookup.ts'
import type { Safe } from './safe.ts'

export { entryAt, itemAt, present } from './lookup.ts'

export type { Node }

export type Visit = {
  node: Node
  parent: Node
  ancestors: readonly Node[]
  key: string
  chain: Node | null
  inFunction: boolean
}

// The path is the project path the source was parsed under, which its cases file sits beside.
export type Parsed = { program: Program; comments: { value: string; start: number; end: number }[]; path: string }

const runtimeTypes: ReadonlySet<string> = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
  'TSInstantiationExpression',
  'TSParameterProperty',
  'TSEnumDeclaration',
  'TSEnumBody',
  'TSEnumMember',
  'TSModuleDeclaration',
  'TSModuleBlock',
])

const chainKeys: ReadonlySet<string> = new Set(['object', 'callee', 'expression'])

const functionTypes: ReadonlySet<string> = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

// visitorKeys name only child slots, and each holds a node, an array of nodes, or nothing.
const isNode = (value: unknown): value is Node => Boolean(value)

// Type-only TS nodes hold no runtime code, so they are skipped whole, type annotations under runtime code included.
export const holdsRuntime = (node: Node): boolean => !('declare' in node && node.declare === true) && (!node.type.startsWith('TS') || runtimeTypes.has(node.type))

export const parse = (source: string, path: string): Safe<Parsed, CrushError> => {
  // ESLint's code paths chain `a || (b || c)` as one fork only with no ParenthesizedExpression between, as standard ESTree has none.
  // Oxc guesses a script for a file with no import or export, so every file is read as the module ESLint 10 reads it as.
  const { program, comments, errors } = parseSync(path, source, { preserveParens: false, sourceType: 'module' })
  const [error] = errors
  if (error) return failed(`${path}: ${error.message}`)
  return { data: { program, comments, path }, error: null }
}

// Every node whose type can be T, including one oxc types with a union of names, as a method that may be abstract.
export type NodeOf<T extends Node['type']> = Node extends infer N ? (N extends { type: infer K } ? (T extends K ? N : never) : never) : never

const isType = <T extends Node['type']>(node: Node, type: T): node is NodeOf<T> => node.type === type

// A node narrowed to the type its caller knows it holds, as a decision's kind fixes its node, refusing any other.
export const ofType = <T extends Node['type']>(node: Node, type: T): NodeOf<T> => {
  if (!isType(node, type)) throw new Error(`${node.type} where ${type} was expected`)
  return node
}

// One visit of a walk, with how many ancestors it has, so a replay can rebuild the ancestors stack.
type Step = { visit: Visit; depth: number }

// The visits of a node's children in order, each with the parent, key, chain and inFunction the walk gives it.
const childVisitsOf = (visit: Visit): Step[] => {
  const { node, ancestors } = visit
  const depth = ancestors.length
  const inFunction = visit.inFunction || functionTypes.has(node.type)
  // A ChainExpression's one key is a chain key, so a chain passes only down the keys that continue it.
  const ownChain = node.type === 'ChainExpression' ? node : visit.chain
  const visits: Step[] = []
  for (const key of valueAt(visitorKeys, node.type)) {
    const chain = chainKeys.has(key) ? ownChain : null
    const value: unknown = Reflect.get(node, key)
    for (const child of Array.isArray(value) ? value : [value]) {
      if (isNode(child)) visits.push({ visit: { node: child, parent: node, ancestors, key, chain, inFunction }, depth })
    }
  }

  return visits
}

// The ancestors array is shared and changes as the walk moves, so a visitor reads it only during its own call.
// The walk keeps its own stack so a tree deeper than the call stack is walked whole.
const walkTree = (root: Node, onNode: (visit: Visit) => void): void => {
  const ancestors: Node[] = [root]
  // The root itself is never visited, so every visited node has a parent.
  const pending = childVisitsOf({ node: root, parent: root, ancestors, key: root.type, chain: null, inFunction: false }).toReversed()
  for (let step = pending.pop(); step; step = pending.pop()) {
    const { visit, depth } = step
    ancestors.length = depth
    if (!holdsRuntime(visit.node)) continue
    onNode(visit)
    ancestors.push(visit.node)
    for (const child of childVisitsOf(visit).toReversed()) pending.push(child)
  }

  ancestors.length = 1
}

// The visits a walk driven from outside makes, as the CFG's one walk enters and leaves each node: only runtime nodes are visited, each with the same parent, ancestors, chain and inFunction `walk` gives it.
export const visitorOf = (root: Node, onNode: (visit: Visit) => void): { enter: (node: Node, parent: Node, key: string) => void; exit: () => void } => {
  const ancestors: Node[] = [root]
  const open: Visit[] = []
  let above: Visit = { node: root, parent: root, ancestors, key: root.type, chain: null, inFunction: false }
  const enter = (node: Node, parent: Node, key: string): void => {
    const ownChain = parent.type === 'ChainExpression' ? parent : above.chain
    const visit: Visit = { node, parent, ancestors, key, chain: chainKeys.has(key) ? ownChain : null, inFunction: above.inFunction || functionTypes.has(parent.type) }
    onNode(visit)
    ancestors.push(node)
    open.push(above)
    above = visit
  }

  const exit = (): void => {
    ancestors.pop()
    above = open.pop() ?? above
  }

  return { enter, exit }
}

// Nothing changes a parsed tree, so a program's visits are kept in order and replayed for each check, where a subtree keeps the recursive walk.
// Every kept visit shares its program's one ancestors stack, so a walk of a program already replaying walks afresh.
type Replay = { steps: Step[]; ancestors: Node[]; isReplaying: boolean }

const replays = new WeakMap<Node, Replay>()

const replayOf = (program: Node): Replay => {
  const kept = replays.get(program)
  if (kept) return kept
  const ancestors: Node[] = [program]
  const steps: Step[] = []
  walkTree(program, (visit) => steps.push({ visit: { ...visit, ancestors }, depth: visit.ancestors.length }))
  const replay = { steps, ancestors, isReplaying: false }
  replays.set(program, replay)
  return replay
}

export const walk = (root: Node, onNode: (visit: Visit) => void): void => {
  const replay = root.type === 'Program' ? replayOf(root) : null
  if (!replay) return walkTree(root, onNode)
  if (replay.isReplaying) return walkTree(root, onNode)
  const { steps, ancestors } = replay
  replay.isReplaying = true
  for (const { visit, depth } of steps) {
    ancestors.length = depth
    onNode(visit)
    ancestors.push(visit.node)
  }

  ancestors.length = 1
  replay.isReplaying = false
}

// A member's property and an object's key name a slot, not a variable, unless written in brackets.
// The slot that holds a property name under each node kind that has one, a member's property or a key in an object or class.
const propertySlots: ReadonlyMap<string, string> = new Map([
  ['MemberExpression', 'property'],
  ['Property', 'key'],
  ['MethodDefinition', 'key'],
  ['PropertyDefinition', 'key'],
])

export const namesProperty = (parent: Node, key: string): boolean => propertySlots.get(parent.type) === key && !('computed' in parent && parent.computed)

type Span = { start: number; end: number }

// Whether an offset sits inside one of a file's comments, which the parser lists in source order.
export const isInComment = (comments: readonly Span[], at: number): boolean => {
  let low = 0
  let high = comments.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (itemAt(comments, middle).end <= at) low = middle + 1
    else high = middle
  }

  const comment = comments.at(low)
  return comment !== undefined && comment.start <= at
}

export type TokenInput = { source: string; comments: readonly Span[]; token: string; from: number; to: number }

// Where the first `token` between two offsets starts that no comment holds, as an operator between its operands.
export const tokenAt = ({ source, comments, token, from, to }: TokenInput): number => {
  for (let at = source.indexOf(token, from); at !== -1 && at + token.length <= to; at = source.indexOf(token, at + 1)) {
    if (!isInComment(comments, at)) return at
  }

  throw new Error(`no ${token} outside a comment between ${from} and ${to}`)
}

// Matches each line terminator JavaScript reads, a carriage return and line feed as one.
export const lineBreakPattern = /\r\n|[\n\r\u2028\u2029]/g

// The offsets where a source's lines start, the first included.
export const lineStartsOf = (source: string): number[] => [0, ...Array.from(source.matchAll(lineBreakPattern), (match) => match.index + match[0].length)]

const lineBreaks: ReadonlySet<string> = new Set(['\n', '\r', '\u2028', '\u2029'])

// Where the line holding an offset starts, just past the nearest line terminator before it.
export const lineStartOf = (source: string, offset: number): number => {
  let at = offset
  while (at > 0 && !lineBreaks.has(source.charAt(at - 1))) at--
  return at
}

type Position = { line: number; column: number }

export const locate = (source: string): ((offset: number) => Position) => {
  const starts = lineStartsOf(source)
  // A scan looks up every fork and site, so the last line start at or before the offset is found by halving.
  return (offset: number) => {
    let low = 0
    let high = starts.length - 1
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      if (itemAt(starts, middle) <= offset) low = middle
      else high = middle - 1
    }

    return { line: low + 1, column: offset - itemAt(starts, low) }
  }
}
