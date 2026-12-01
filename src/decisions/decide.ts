import { entryAt, locate, namesProperty, type Node, type Parsed, walk } from '../utils/ast.ts'
import type { Paths } from '../graph/cfg/paths.ts'
import type { DecisionKind } from './decisions.ts'

// The next segments each side of a decision leads to, both empty where no node marks a side.
export type Sides = { true: string[]; false: string[] }

// How the instrumenter sees which side a fork took at run time: the span it wraps, and what it reads there.
// A plain test reads the span's value; a short-circuit or logical assignment splits at its operator into a left and a right; a hook passes the span through one of the counters.
// A case or default also carries its switch's discriminant text, and a computed logical assignment the object and key it captures once.
type ShortOperator = '&&' | '||' | '??' | '&&=' | '||=' | '??='
type HookOperator = 'case' | 'default' | 'of' | 'in' | 'value' | 'optional' | 'method' | 'callback'
export type Probe = {
  start: number
  end: number
  operator: '' | ShortOperator | HookOperator
  leftStart: number
  leftEnd: number
  rightStart: number
  rightEnd: number
  discriminant: string
  reference: { objectStart: number; objectEnd: number; propertyStart: number; propertyEnd: number } | null
}

// One place the code can go more than one way, keyed by its kind, function and code, with the segments it forks from and where each side goes.
// The probe is how the instrumenter observes it, absent for a kind it does not wrap, as a value that may throw.
// The key is its line and column, for a reader; the id names it by kind, function, code and occurrence, so it holds while edits move it.
export type Decision = { kind: DecisionKind; key: string; id: string; owner: string; node: Node; segments: string[]; sides: Sides; probe: Probe | undefined }

// A decision as the walk finds it, before its id, which needs every function the file declares.
type Found = Omit<Decision, 'id' | 'owner'>

// A probe over a span whose left part is the whole span, the shape every hook and plain test takes.
export const probeOf = (operator: Probe['operator'], span: { start: number; end: number }, discriminant: string): Probe => ({
  start: span.start,
  end: span.end,
  operator,
  leftStart: span.start,
  leftEnd: span.end,
  rightStart: span.end,
  rightEnd: span.end,
  discriminant,
  reference: null,
})

// A node that runs only on one side of its decision, which tells that side's next segment from the others.
type Marker = { node: Node; side: boolean }

// What every decision kind calls: the source and its comments, a key for an offset, and the two ways to add a decision.
export type Decide = {
  source: string
  comments: Parsed['comments']
  add: (kind: DecisionKind, offset: number, node: Node, anchor: Node, marker?: Marker, probe?: Probe) => void
  decideTest: (kind: DecisionKind, owner: Node, test: Node, marker?: Marker, probe?: Probe) => void
  isChained: (node: Node) => boolean
  isParameter: (name: string, ancestors: readonly Node[]) => boolean
}

type Logical = Extract<Node, { type: 'LogicalExpression' }>

const isChainLink = (node: Node): node is Logical => node.type === 'LogicalExpression' && node.operator !== '??'

// A test's `&&` and `||` chain, its links and its operands left to right across nested groups, each operand with its marker.
// An operand left of `&&` goes on to the right side when true, one left of `||` when false, and the test's last operand takes the test's own marker.
// The walk keeps its own stack, so a chain longer than the call stack is read whole.
const chainOf = (test: Node, marker?: Marker): { links: Logical[]; markers: Map<Node, Marker | undefined> } => {
  const links: Logical[] = []
  const markers = new Map<Node, Marker | undefined>()
  const pending: { node: Node; inherited: Marker | undefined }[] = [{ node: test, inherited: marker }]
  for (let next = pending.pop(); next; next = pending.pop()) {
    const { node, inherited } = next
    if (!isChainLink(node)) {
      markers.set(node, inherited)
      continue
    }

    links.push(node)
    pending.push({ node: node.right, inherited }, { node: node.left, inherited: { node: node.right, side: node.operator === '&&' } })
  }

  return { links, markers }
}

// A read the instrumenter can capture once: a name, `this`, or a property chain with no call or computed key.
export const readsPlainly = (node: Node): boolean => {
  if (node.type === 'ChainExpression') return readsPlainly(node.expression)
  if (node.type === 'Identifier' || node.type === 'ThisExpression') return true
  return node.type === 'MemberExpression' && !node.computed && readsPlainly(node.object)
}

export const propertyNameOf = (callee: Node): string => {
  if (callee.type !== 'MemberExpression' || callee.computed || callee.property.type !== 'Identifier') return ''
  return callee.property.name
}

export const objectNameOf = (callee: Node): string => {
  if (callee.type !== 'MemberExpression' || callee.object.type !== 'Identifier') return ''
  return callee.object.name
}

// The names a function's parameters bind, leaving out property keys and default values.
export const parameterNamesOf = (fn: Node): Set<string> => {
  const names = new Set<string>()
  if (fn.type !== 'FunctionDeclaration' && fn.type !== 'FunctionExpression' && fn.type !== 'ArrowFunctionExpression') {
    return names
  }
  for (const param of fn.params) {
    if (param.type === 'Identifier') names.add(param.name)
    walk(param, ({ node, parent, key }) => {
      if (node.type === 'Identifier' && key !== 'right' && !namesProperty(parent, key)) names.add(node.name)
    })
  }

  return names
}

// The tools every decision kind of one file calls during the walk, and, once the walk has built the file's code paths, the decisions they added.
// A decision's segments and sides need the whole path, so each call is kept and resolved at the end, while the links a test claims are marked at once, since a later visit reads them.
export const toolsOf = (source: string, comments: Parsed['comments']): { tools: Decide; finish: (paths: Paths) => Found[] } => {
  const at = locate(source)
  const keyAt = (offset: number): string => {
    const { line, column } = at(offset)
    return `L${line}C${column}`
  }

  const calls: ((resolve: Resolver) => void)[] = []
  const chained = new Set<Node>()
  const parameters = new Map<Node, Set<string>>()

  const isParameter = (name: string, ancestors: readonly Node[]): boolean => {
    return ancestors.some((ancestor) => {
      const kept = parameters.get(ancestor)
      if (kept) return kept.has(name)
      const names = parameterNamesOf(ancestor)
      parameters.set(ancestor, names)
      return names.has(name)
    })
  }

  const add: Decide['add'] = (...args) => calls.push((resolve) => resolve.add(...args))
  const decideTest: Decide['decideTest'] = (...args) => {
    for (const link of chainOf(args[2]).links) chained.add(link)
    calls.push((resolve) => resolve.decideTest(...args))
  }

  const finish = (paths: Paths): Found[] => {
    const resolve = resolverOf(paths, keyAt)
    for (const call of calls) call(resolve)
    return resolve.decisions
  }

  return { tools: { source, comments, add, decideTest, isChained: (node) => chained.has(node), isParameter }, finish }
}

type Resolver = Pick<Decide, 'add' | 'decideTest'> & { decisions: Found[] }

// Adds each decision with the segments it forks from and where each side goes, read from the file's finished code paths.
const resolverOf = (paths: Paths, keyAt: (offset: number) => string): Resolver => {
  const segmentsOf = (node: Node): string[] => entryAt(paths.exits, node, `${node.type} at ${keyAt(node.start)}`)

  const segments = paths.graphs.flatMap((graph) => graph.segments)
  const nextOf = new Map(segments.map((segment) => [segment.id, segment.next]))
  // Every segment that lists a node, where its side of a decision can start.
  const listedIn = new Map<Node, Set<string>>()
  for (const segment of segments) {
    for (const node of segment.nodes) listedIn.set(node, (listedIn.get(node) ?? new Set()).add(segment.id))
  }

  // Each fork segment's next segment listing the marker is the marker's side, and its other next segments the other side.
  // A next segment that starts another operand of a chain stays inside it, as `b` after `a` false in `a || b`, so it is no side.
  const sidesOf = (forks: string[], marker: Marker | undefined, inside: ReadonlySet<string> = new Set()): Sides => {
    const sides: Sides = { true: [], false: [] }
    if (!marker) return sides
    const marked = entryAt(listedIn, marker.node, `${marker.node.type} at ${keyAt(marker.node.start)}`)
    const deciding = forks.map((fork) => entryAt(nextOf, fork, `segment ${fork}`)).filter((next) => next.length > 1 && next.some((id) => marked.has(id)))
    for (const next of deciding) {
      for (const id of next.filter((each) => !inside.has(each))) {
        const side = marked.has(id) === marker.side ? 'true' : 'false'
        if (!sides[side].includes(id)) sides[side].push(id)
      }
    }

    return sides
  }

  const decisions: Found[] = []
  const add = (kind: DecisionKind, offset: number, node: Node, anchor: Node, marker?: Marker, probe?: Probe): void => {
    const forks = segmentsOf(anchor)
    decisions.push({ kind, key: keyAt(offset), node, segments: forks, sides: sidesOf(forks, marker), probe })
  }

  // A test splits into its operands, whose own `&&` and `||` links are then no short-circuits of their own.
  // A chain leaves for either side from any operand that decides it, as `a` false skips `b` in `a && b`, so the whole test forks from every operand's exits too.
  // A next segment that starts another operand stays inside the chain, and every other one is the whole test's true side when it holds the marker.
  // A test is read as its own value unless the caller names another probe, as a braced callback's result.
  const decideTest = (kind: DecisionKind, owner: Node, test: Node, marker?: Marker, probe?: Probe): void => {
    const forkKey = keyAt(owner.start)
    const { links, markers } = chainOf(test, marker)
    const parts = links.length ? [...markers.keys()] : []
    const operands = parts.map((part, index) => ({
      kind: 'operand' as const,
      key: `${forkKey}.${index}`,
      node: part,
      segments: segmentsOf(part),
      sides: sidesOf(segmentsOf(part), markers.get(part)),
      probe: probeOf('', part, ''),
    }))
    const forks = [...new Set([test, ...parts].flatMap(segmentsOf))]
    const inside = new Set<string>()
    for (const part of parts) {
      for (const id of entryAt(listedIn, part, `${part.type} at ${keyAt(part.start)}`)) inside.add(id)
    }

    const sides = sidesOf(forks, marker, inside)
    decisions.push({ kind, key: forkKey, node: owner, segments: forks, sides, probe: probe ?? probeOf('', test, '') }, ...operands)
  }

  return { add, decideTest, decisions }
}
