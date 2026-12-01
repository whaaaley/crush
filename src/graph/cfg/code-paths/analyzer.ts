import type { Node, Program } from 'oxc-parser'
import { type Faults, noFaults } from '../../../utils/faults.ts'
import { headOf, idsFrom, isReachable, markUsed, nextId, type PathSegment } from './segments.ts'
import * as path from './state.ts'

// One block of code that always runs together, with the blocks that can run next, as ESLint's code-path segment.
export type Segment = { id: string; nodes: Node[]; reachable: boolean; next: string[]; loops: string[] }

// One function's or the module's code path, as ESLint builds it.
export type Graph = {
  id: string
  root: Node
  segments: Segment[]
  initial: string
  final: string[]
  returned: string[]
  thrown: string[]
}

// Every code path of a file, with each node's segments as the walk leaves it, which is where a decision on that node forks.
export type CodePaths = { graphs: Graph[]; exits: Map<Node, string[]> }

// A segment open now, with the nodes listed in it so far.
type Active = { segment: PathSegment; listed: Node[] }

// One code path while the walk is inside it: its state, the segments open now in the order they started, as ESLint's events report them, and the nodes listed in each segment started.
type Open = { upper: Open | null; id: string; root: Node; state: path.State; active: Active[]; nodes: Map<PathSegment, Node[]> }

const breakablePattern = /^(?:(?:Do)?While|For(?:In|Of)?|Switch)Statement$/u

// A logical assignment forks as the operator it assigns through, as `a ||= b` forks as `a || b`.
const assignmentChoices: ReadonlyMap<string, path.ChoiceKind> = new Map([
  ['&&=', '&&'],
  ['||=', '||'],
  ['??=', '??'],
])

const isOptional = (node: Node): boolean => 'optional' in node && node.optional === true

const labelOf = (parent: Node): string | null => (parent.type === 'LabeledStatement' ? parent.label.name : null)

const testedTypes: ReadonlySet<string> = new Set(['ConditionalExpression', 'IfStatement', 'WhileStatement', 'DoWhileStatement', 'ForStatement'])

// A test whose value decides which way its parent goes, so its own `&&` or `||` hands its sides up rather than joining them.
const isForkingByTrueOrFalse = (node: Node, parent: Node): boolean => {
  if (parent.type === 'LogicalExpression') return true
  if (parent.type === 'AssignmentExpression') return assignmentChoices.has(parent.operator)
  return testedTypes.has(parent.type) && 'test' in parent && parent.test === node
}

// A literal test is a constant ESLint reads as always true or false, as `while (true)`.
const constantOf = (node: Node): boolean | undefined => (node.type === 'Literal' ? Boolean(node.value) : undefined)

// An identifier that reads a variable, which can throw inside a try, unlike a label, a declared name or a plain key.
const isIdentifierReference = (node: Node, parent: Node): boolean => {
  switch (parent.type) {
    case 'LabeledStatement':
    case 'BreakStatement':
    case 'ContinueStatement':
    case 'ArrayPattern':
    case 'RestElement':
    case 'CatchClause':
      return false
    case 'ClassDeclaration':
    case 'ClassExpression':
    case 'VariableDeclarator':
      return !('id' in parent) || parent.id !== node
    case 'Property':
    case 'PropertyDefinition':
    case 'MethodDefinition':
      return parent.key !== node || ('computed' in parent && parent.computed) || ('shorthand' in parent && parent.shorthand)
    default:
      return true
  }
}

// ESLint's code-path analyzer, driven by a walk that enters and leaves every node by oxc's child keys, the root as its own parent.
export const codePathWalker = (program: Program): CodePaths & { faults: Faults; enter: (node: Node, parent: Node) => void; exit: (node: Node, parent: Node) => void } => {
  const graphs: Graph[] = []
  const exits = new Map<Node, string[]>()
  const faults = noFaults()
  const pathIds = idsFrom('s')

  // Lists a node in every segment open now, the segments it runs in.
  const list = (opened: Open, node: Node): void => {
    for (const { listed } of opened.active) listed.push(node)
  }

  const startSegment = (opened: Open, segment: PathSegment): void => {
    markUsed(segment)
    const listed: Node[] = []
    opened.active.push({ segment, listed })
    opened.nodes.set(segment, listed)
  }

  // A finally block's thrown copy ends at its try statement while the normal copy stays open for the code after it, so an end closes only its own segment.
  const endSegment = (opened: Open, segment: PathSegment): void => {
    opened.active = opened.active.filter((active) => active.segment !== segment)
  }

  const forwardCurrentToHead = (opened: Open): void => {
    const { state } = opened
    const current = state.current
    const head = headOf(state.fork)
    if (head === current) return
    for (const [index, segment] of current.entries()) {
      if (segment !== head[index]) endSegment(opened, segment)
    }

    state.current = head
    for (const [index, segment] of head.entries()) {
      if (segment !== current[index]) startSegment(opened, segment)
    }
  }

  // A loop is drawn only between reachable segments, as ESLint reports it.
  const onLooped = (from: PathSegment, to: PathSegment): void => {
    if (from.reachable && to.reachable) from.loops.push(to.id)
  }

  const openOf = (root: Node, upper: Open | null): Open => {
    const id = nextId(pathIds)
    return { upper, id, root, state: path.stateOf(idsFrom(`${id}_`), faults, onLooped), active: [], nodes: new Map() }
  }

  // The module's own path is open from the start, so every node is inside one.
  let opened = openOf(program, null)

  // A function's own path starts before its node is listed, so the node is also listed where it sits in the enclosing path.
  const startCodePath = (root: Node): void => {
    forwardCurrentToHead(opened)
    list(opened, root)
    opened = openOf(root, opened)
  }

  const endCodePath = (): void => {
    const ended = opened
    const { state, nodes } = ended
    path.makeFinal(state)
    opened = ended.upper ?? ended
    // An empty unreachable segment is never started, so every segment reached from the first is gathered here too.
    const seen = new Set<PathSegment>()
    const pending = [state.initial]
    for (let raw = pending.pop(); raw; raw = pending.pop()) {
      if (seen.has(raw)) continue
      seen.add(raw)
      if (!nodes.has(raw)) nodes.set(raw, [])
      pending.push(...raw.allNext)
    }

    const idsOf = (segments: PathSegment[]): string[] => segments.map((segment) => segment.id)
    graphs.push({
      id: ended.id,
      root: ended.root,
      segments: [...nodes].map(([segment, listed]) => ({ id: segment.id, nodes: listed, reachable: segment.reachable, next: idsOf(segment.allNext), loops: segment.loops })),
      initial: state.initial.id,
      final: idsOf(state.final),
      returned: idsOf(state.returned),
      thrown: idsOf(state.thrown),
    })
  }

  const preprocess = (state: path.State, node: Node, parent: Node): void => {
    switch (parent.type) {
      case 'CallExpression':
        if (isOptional(parent) && parent.arguments[0] === node) path.makeLogicalRight(state)
        return
      case 'MemberExpression':
        if (isOptional(parent) && parent.property === node) path.makeLogicalRight(state)
        return
      case 'LogicalExpression':
        if (parent.right === node) path.makeLogicalRight(state)
        return
      case 'AssignmentExpression':
        if (parent.right === node && assignmentChoices.has(parent.operator)) path.makeLogicalRight(state)
        return
      case 'ConditionalExpression':
      case 'IfStatement':
        if (parent.consequent === node) path.makeIfConsequent(state)
        else if (parent.alternate === node) path.makeIfAlternate(state)
        return
      case 'SwitchStatement':
        if (parent.discriminant !== node && parent.cases[0] !== node) path.forkPath(state)
        return
      case 'SwitchCase':
        if (parent.consequent[0] === node) path.makeSwitchCaseBody(state, { isEmpty: false, isDefault: !parent.test })
        return
      case 'TryStatement':
        if (parent.handler === node) path.makeCatchBlock(state)
        else if (parent.finalizer === node) path.makeFinallyBlock(state)
        return
      case 'WhileStatement':
        if (parent.test === node) path.makeWhileTest(state, constantOf(node))
        else path.makeWhileBody(state)
        return
      case 'DoWhileStatement':
        if (parent.body === node) path.makeDoWhileBody(state)
        else path.makeDoWhileTest(state, constantOf(node))
        return
      case 'ForStatement':
        if (parent.test === node) path.makeForTest(state, constantOf(node))
        else if (parent.update === node) path.makeForUpdate(state)
        else if (parent.body === node) path.makeForBody(state)
        return
      case 'ForInStatement':
      case 'ForOfStatement':
        if (parent.left === node) path.makeForInOfLeft(state)
        else if (parent.right === node) path.makeForInOfRight(state)
        else path.makeForInOfBody(state)
        return
      case 'AssignmentPattern':
        if (parent.right === node) {
          path.pushFork(state)
          path.forkBypassPath(state)
          path.forkPath(state)
        }

        return
      case 'PropertyDefinition':
        if (parent.value === node) startCodePath(node)
    }
  }

  // The root is its own parent, so only it skips the step its parent takes before it.
  const enterNode = (node: Node, parent: Node): void => {
    if (node !== parent) preprocess(opened.state, node, parent)
    switch (node.type) {
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
      case 'StaticBlock':
        startCodePath(node)
        break
      case 'ChainExpression':
        path.pushChain(opened.state)
        break
      case 'CallExpression':
      case 'MemberExpression':
        if (isOptional(node)) path.makeOptionalNode(opened.state)
        break
      case 'LogicalExpression':
        path.pushChoice(opened.state, { kind: node.operator, isForkingAsResult: isForkingByTrueOrFalse(node, parent) })
        break
      case 'AssignmentExpression': {
        const kind = assignmentChoices.get(node.operator)
        if (kind) path.pushChoice(opened.state, { kind, isForkingAsResult: isForkingByTrueOrFalse(node, parent) })
        break
      }
      case 'ConditionalExpression':
      case 'IfStatement':
        path.pushChoice(opened.state, { kind: 'test', isForkingAsResult: false })
        break
      case 'SwitchStatement':
        path.pushSwitch(
          opened.state,
          node.cases.some((each) => each.test !== null),
          labelOf(parent),
        )
        break
      case 'TryStatement':
        path.pushTry(opened.state, node.finalizer !== null)
        break
      case 'WhileStatement':
      case 'DoWhileStatement':
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement':
        path.pushLoop(opened.state, node.type, labelOf(parent))
        break
      case 'LabeledStatement':
        if (!breakablePattern.test(node.body.type)) path.pushBreak(opened.state, { breakable: false, label: node.label.name })
        break
    }

    forwardCurrentToHead(opened)
    list(opened, node)
  }

  const exitNode = (node: Node, parent: Node): void => {
    const { state } = opened
    let isForwarded = false
    switch (node.type) {
      case 'ChainExpression':
        path.popChain(state)
        break
      case 'IfStatement':
      case 'ConditionalExpression':
      case 'LogicalExpression':
        path.popChoice(state)
        break
      case 'AssignmentExpression':
        if (assignmentChoices.has(node.operator)) path.popChoice(state)
        break
      case 'SwitchStatement':
        path.popSwitch(state)
        break
      case 'SwitchCase':
        if (node.consequent.length === 0) path.makeSwitchCaseBody(state, { isEmpty: true, isDefault: !node.test })
        if (isReachable(state.fork)) isForwarded = true
        break
      case 'TryStatement':
        path.popTry(state)
        break
      case 'BreakStatement':
        forwardCurrentToHead(opened)
        path.makeBreak(state, node.label?.name ?? null)
        isForwarded = true
        break
      case 'ContinueStatement':
        forwardCurrentToHead(opened)
        path.makeContinue(state, node.label?.name ?? null)
        isForwarded = true
        break
      case 'ReturnStatement':
        forwardCurrentToHead(opened)
        path.makeReturn(state)
        isForwarded = true
        break
      case 'ThrowStatement':
        forwardCurrentToHead(opened)
        path.makeThrow(state)
        isForwarded = true
        break
      case 'Identifier':
        if (isIdentifierReference(node, parent)) {
          path.makeFirstThrowable(state)
          isForwarded = true
        }

        break
      case 'CallExpression':
      case 'ImportExpression':
      case 'MemberExpression':
      case 'NewExpression':
        path.makeFirstThrowable(state)
        break
      case 'YieldExpression':
        path.makeYield(state)
        break
      case 'WhileStatement':
      case 'DoWhileStatement':
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement':
        path.popLoop(state)
        break
      case 'AssignmentPattern':
        path.popFork(state)
        break
      case 'LabeledStatement':
        if (!breakablePattern.test(node.body.type)) path.popBreak(state)
        break
    }

    if (!isForwarded) forwardCurrentToHead(opened)
    exits.set(
      node,
      opened.active.map(({ segment }) => segment.id),
    )
    switch (node.type) {
      case 'Program':
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
      case 'StaticBlock':
        endCodePath()
        break
      case 'CallExpression':
        if (isOptional(node) && node.arguments.length === 0) path.makeLogicalRight(opened.state)
        break
    }

    if (parent.type === 'PropertyDefinition' && parent.value === node) endCodePath()
  }

  return { enter: enterNode, exit: exitNode, graphs, exits, faults }
}
