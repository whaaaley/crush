import { entryAt, isInComment, lineStartOf, namesProperty, type Node, ofType, type Parsed, walk } from '../utils/ast.ts'
import type { Dedent, Edit } from './crush.ts'

// Where a node sits: the node holding it and the slot it fills there.
type Place = { parent: Node; key: string }

// A file as a fold reads it: its text, its comments, each node's place, which the tree itself does not carry, and each comment's end by its start and start by its end.
export type Shape = { source: string; comments: Parsed['comments']; placeOf: (node: Node) => Place; commentEnds: ReadonlyMap<number, number>; commentStarts: ReadonlyMap<number, number> }

// What a removal leaves of the source: its edits, and the lines they leave too deep.
export type Fold = { edits: Edit[]; dedents: Dedent[] }

type Span = { start: number; end: number }

export const shapeOf = (source: string, parsed: Parsed): Shape => {
  const places = new Map<Node, Place>()
  walk(parsed.program, ({ node, parent, key }) => {
    places.set(node, { parent, key })
  })
  return {
    source,
    comments: parsed.comments,
    placeOf: (node) => entryAt(places, node, `the place of ${node.type} at ${node.start}`),
    commentEnds: new Map(parsed.comments.map(({ start, end }) => [start, end])),
    commentStarts: new Map(parsed.comments.map(({ start, end }) => [end, start])),
  }
}

const cut = (span: Span): Edit => ({ start: span.start, end: span.end, text: '' })

// Matches the first character past a line's opening spaces and tabs, or the end of the text.
export const indentEndPattern = /[^ \t]|$/

export const indentAt = (source: string, offset: number): string => {
  const line = source.slice(lineStartOf(source, offset))
  return line.slice(0, line.search(indentEndPattern))
}

// Matches what may follow a statement on its line when nothing else shares it: spaces, one semicolon, and the line terminator.
export const lineRestPattern = /^[ \t]*;?[ \t]*(?:\r\n|[\n\r\u2028\u2029]|$)/

// Matches a span of nothing but spaces and tabs.
export const blankPattern = /^[ \t]*$/

// A statement's own lines, indentation and line break included, when it shares them with nothing; else its span.
const ownLinesOf = (source: string, span: Span): Span => {
  const start = lineStartOf(source, span.start)
  const rest = lineRestPattern.exec(source.slice(span.end))
  if (!rest || !blankPattern.test(source.slice(start, span.start))) return span
  return { start, end: span.end + rest[0].length }
}

// The statements a node sits among, when it sits in a list of them.
const listIn = (parent: Node): Node[] | null => {
  if (parent.type === 'Program' || parent.type === 'BlockStatement' || parent.type === 'StaticBlock') return parent.body
  return parent.type === 'SwitchCase' ? parent.consequent : null
}

// The characters that, opening a line, continue the statement above it rather than start one of their own.
const continuing: ReadonlySet<string> = new Set(['(', '[', '`', '+', '-', '/', '<'])

// The semicolon a fold writes before text it leaves opening a statement in a list, where that text would otherwise continue the line above.
const guardAt = (source: string, at: number): string => (continuing.has(source.charAt(at)) ? ';' : '')

// Whether an expression opens a statement sitting in a list, where what a fold leaves of it starts that statement.
export const opensListed = (shape: Shape, node: Node): boolean => {
  const { parent } = shape.placeOf(node)
  return parent.start === node.start && listIn(shape.placeOf(parent).parent) !== null
}

// A statement folded to nothing: gone from a list, gone with its `else` as an alternate, and an empty block where the grammar needs a statement.
export const removed = (shape: Shape, node: Node): Fold => {
  const { parent, key } = shape.placeOf(node)
  if (listIn(parent)) return { edits: [cut(ownLinesOf(shape.source, node))], dedents: [] }
  if (parent.type === 'IfStatement' && key === 'alternate') return { edits: [cut({ start: parent.consequent.end, end: node.end })], dedents: [] }
  return { edits: [{ start: node.start, end: node.end, text: '{}' }], dedents: [] }
}

// Whether a statement declares a name its whole function sees from the top: a function it declares itself, or a `var` anywhere in it outside a function of its own.
const hoists = (statement: Node): boolean => {
  let found = statement.type === 'FunctionDeclaration' || (statement.type === 'VariableDeclaration' && statement.kind === 'var')
  walk(statement, ({ node, inFunction }) => {
    if (!inFunction && node.type === 'VariableDeclaration' && node.kind === 'var') found = true
  })
  return found
}

const exitTypes: ReadonlySet<string> = new Set(['ReturnStatement', 'ThrowStatement', 'BreakStatement', 'ContinueStatement'])

// Where a statement's fold ends: past the statements after it when what it keeps always leaves, since nothing reaches them.
// A function or `var` declared after it is hoisted above the exit, where earlier code may read its name, so its followers stay.
const endAfter = (list: Node[], node: Node, child: Node): number => {
  const followers = list.slice(list.indexOf(node) + 1)
  const last = followers.at(-1)
  const final = child.type === 'BlockStatement' ? child.body.at(-1) : child
  if (!last || !final || !exitTypes.has(final.type) || followers.some(hoists)) return node.end
  return last.end
}

const functionTypes: ReadonlySet<string> = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'Program'])

type Declaration = Extract<Node, { type: 'VariableDeclaration' }>

// The names a list of statements declares for its own scope, and with `withVar` the names any `var` in them declares for the whole function.
const declaredBy = (statements: Node[], withVar: boolean): Set<string> => {
  const names = new Set<string>()
  const add = (declaration: Declaration): void => {
    for (const { id } of declaration.declarations) {
      if (id.type === 'Identifier') names.add(id.name)
      walk(id, ({ node, parent, key }) => {
        if (node.type === 'Identifier' && key !== 'right' && !namesProperty(parent, key)) names.add(node.name)
      })
    }
  }

  for (const statement of statements) {
    if ((statement.type === 'ClassDeclaration' || statement.type === 'FunctionDeclaration') && statement.id) names.add(statement.id.name)
    if (statement.type === 'VariableDeclaration' && (withVar || statement.kind !== 'var')) add(statement)
    if (!withVar) continue
    walk(statement, ({ node, inFunction }) => {
      if (!inFunction && node.type === 'VariableDeclaration' && node.kind === 'var') add(node)
    })
  }

  return names
}

// Whether any of the names is written in the function holding a span, outside that span.
const isWrittenOutside = (shape: Shape, within: Node, names: ReadonlySet<string>): boolean => {
  if (!names.size) return false
  let scope: Node = within
  while (!functionTypes.has(scope.type)) scope = shape.placeOf(scope).parent
  let isWritten = false
  walk(scope, ({ node }) => {
    const isOutside = node.start < within.start || node.end > within.end
    if (isOutside && node.type === 'Identifier' && names.has(node.name)) isWritten = true
  })
  return isWritten
}

const resourceKinds: ReadonlySet<string> = new Set(['using', 'await using'])

// A block keeps its braces when a name it declares is written anywhere else in its function, where unwrapping could clash with or capture it.
// One declaring a resource keeps them too, since its closing brace is where the resource is disposed.
const keepsBraces = (shape: Shape, block: Extract<Node, { type: 'BlockStatement' }>): boolean => {
  if (block.body.some((statement) => statement.type === 'VariableDeclaration' && resourceKinds.has(statement.kind))) return true
  return isWrittenOutside(shape, block, declaredBy(block.body, false))
}

// The dedents moving a kept block's lines out, leaving alone each line that starts inside a template literal, whose indentation is part of its string.
const dedentsOf = (block: Node, start: number, end: number, by: number): Dedent[] => {
  const dedents: Dedent[] = []
  let from = start
  walk(block, ({ node }) => {
    // The walk meets templates in source order, so one starting before `from` sits inside a template already stepped over.
    if (node.type !== 'TemplateLiteral' || node.start < from) return
    dedents.push({ start: from, end: node.start, by })
    from = node.end
  })
  dedents.push({ start: from, end, by })
  return dedents
}

export type HeadInput = { source: string; comments: readonly Span[]; testEnd: number; bodyStart: number }

// Where a statement's head closes, just past the last `)` between its test and its body that no comment holds.
export const headCloseOf = ({ source, comments, testEnd, bodyStart }: HeadInput): number => {
  let close = testEnd
  for (let at = source.indexOf(')', testEnd); at !== -1 && at < bodyStart; at = source.indexOf(')', at + 1)) {
    if (!isInComment(comments, at)) close = at + 1
  }

  return close
}

// A statement folded to one statement it holds, as an `if` to the branch it always takes.
// A block kept in a list loses its braces, its lines moving out one level, and what follows an exit goes with the fold.
// What it leaves in a list opens with a semicolon where it would otherwise continue the line above.
export const kept = (shape: Shape, node: Node, child: Node): Fold => {
  const { source } = shape
  const list = listIn(shape.placeOf(node).parent)
  const end = list ? endAfter(list, node, child) : node.end
  if (child.type === 'BlockStatement' && list && !keepsBraces(shape, child)) {
    const [first] = child.body
    const last = child.body.at(-1)
    if (!first || !last) return removed(shape, node)
    const by = indentAt(source, first.start).length - indentAt(source, node.start).length
    return {
      edits: [{ start: node.start, end: first.start, text: guardAt(source, first.start) }, cut({ start: last.end, end })],
      dedents: by > 0 ? dedentsOf(child, first.start, last.end, by) : [],
    }
  }

  return { edits: [{ start: node.start, end: child.start, text: list ? guardAt(source, child.start) : '' }, cut({ start: child.end, end })], dedents: [] }
}

// Matches a space, tab or line break.
export const spacePattern = /\s/

// A node with the parentheses written around it, which its own span leaves out, looked for no further than the bounds its parent gives.
// A comment between the node and a parenthesis is stepped over, so a pair holding one is still found whole.
const outerOf = (shape: Shape, node: Node, min: number, max: number): Span => {
  const { source, commentEnds, commentStarts } = shape
  let start = node.start
  let opened = 0
  let at = node.start - 1
  while (at >= min) {
    const commentStart = commentStarts.get(at + 1)
    const char = source.charAt(at)
    if (commentStart !== undefined) at = commentStart - 1
    else if (char === '(') {
      opened++
      start = at--
    } else if (spacePattern.test(char)) at--
    else break
  }

  let end = node.end
  let closed = 0
  at = node.end
  while (at < max && closed < opened) {
    const commentEnd = commentEnds.get(at)
    const char = source.charAt(at)
    if (commentEnd !== undefined) at = commentEnd
    else if (char === ')') {
      closed++
      end = ++at
    } else if (spacePattern.test(char)) at++
    else break
  }

  return { start, end }
}

// Matches text that, opening a statement or an arrow's body, would read as a block, a function or a class declaration rather than an expression.
export const opensBlockPattern = /^(?:\{|function\b|class\b|async\s+function\b)/

const typeWrappers: ReadonlySet<string> = new Set(['TSNonNullExpression', 'TSAsExpression', 'TSSatisfiesExpression', 'TSTypeAssertion'])

// The wrappers that leave the member they hold reading as that member: an optional chain, and the type-only `!`, `as`, `satisfies` and `<T>`.
const memberWrappers: ReadonlySet<string> = new Set(['ChainExpression', ...typeWrappers])

const readsMember = (node: Node): boolean => {
  let inner: Node = node
  while (memberWrappers.has(inner.type) && 'expression' in inner && typeof inner.expression === 'object' && inner.expression) inner = inner.expression
  return inner.type === 'MemberExpression'
}

// The comma that keeps a kept member from binding `this` or deleting its property where the expression it replaces is called, tagged or deleted, through any type-only wrapper, as `(0, o.f)!()`.
const unbindOf = (shape: Shape, node: Node, kept: Node): string => {
  let place = shape.placeOf(node)
  while (typeWrappers.has(place.parent.type)) place = shape.placeOf(place.parent)
  const { parent, key } = place
  const isBinding = (parent.type === 'CallExpression' && key === 'callee') || parent.type === 'TaggedTemplateExpression' || (parent.type === 'UnaryExpression' && parent.operator === 'delete')
  return isBinding && readsMember(kept) ? '0, ' : ''
}

// A ternary folded to the branch it always takes.
// A ternary stands bare only where any expression may, so its branch needs parentheses only where it would open a statement or an arrow's body as a block, function or class.
export const keptBranch = (shape: Shape, node: Extract<Node, { type: 'ConditionalExpression' }>, branch: Node): Fold => {
  const { parent } = shape.placeOf(node)
  const outer = outerOf(shape, branch, node.start, node.end)
  const opensStatement = parent.type === 'ExpressionStatement' || parent.type === 'ArrowFunctionExpression'
  const isBare = outer.start === branch.start && opensStatement && opensBlockPattern.test(shape.source.slice(branch.start))
  const grouping = groupingOf(shape, node, branch)
  const guard = opensListed(shape, node) ? (isBare ? ';' : guardAt(shape.source, outer.start)) : ''
  const unbind = unbindOf(shape, node, branch)
  return {
    edits: [
      { start: grouping ? grouping.start : node.start, end: outer.start, text: `${guard}${isBare ? '(' : ''}${unbind}` },
      { start: outer.end, end: grouping ? grouping.end : node.end, text: isBare ? ')' : '' },
    ],
    dedents: [],
  }
}

type Logical = Extract<Node, { type: 'LogicalExpression' }>

// Each side of a logical expression with its own parentheses.
export const sidesOf = (shape: Shape, node: Logical): { left: Span; right: Span } => ({
  left: outerOf(shape, node.left, node.start, node.right.start),
  right: outerOf(shape, node.right, node.left.end, node.end),
})

// A logical expression folded to its right side, its left and its operator gone.
export const keptRight = (shape: Shape, node: Logical): Fold => {
  const grouping = groupingOf(shape, node, node.right)
  const { right } = sidesOf(shape, node)
  if (!grouping) return { edits: [{ start: node.start, end: right.start, text: `${opensListed(shape, node) ? guardAt(shape.source, right.start) : ''}${unbindOf(shape, node, node.right)}` }], dedents: [] }
  return { edits: [cut({ start: grouping.start, end: right.start }), cut({ start: right.end, end: grouping.end })], dedents: [] }
}

// A logical expression folded to its left side, its operator and its right gone.
export const keptLeft = (shape: Shape, node: Logical): Fold => {
  const grouping = groupingOf(shape, node, node.left)
  const { left } = sidesOf(shape, node)
  if (grouping) return { edits: [cut({ start: grouping.start, end: left.start }), cut({ start: left.end, end: grouping.end })], dedents: [] }
  const edits = [cut({ start: left.end, end: node.end })]
  const unbind = unbindOf(shape, node, node.left)
  if (unbind) edits.push({ start: left.start, end: left.start, text: unbind })
  return { edits, dedents: [] }
}

const loopTypes: ReadonlySet<string> = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement'])

// The labels written on a statement, each a `LabeledStatement` around it.
const labelsOf = (shape: Shape, node: Node): Set<string> => {
  const labels = new Set<string>()
  for (let { parent } = shape.placeOf(node); parent.type === 'LabeledStatement'; { parent } = shape.placeOf(parent)) labels.add(parent.label.name)
  return labels
}

// Whether a loop's body holds a `break` or `continue` of the kinds named that acts on this loop: one naming its label, or a bare one no loop inside it holds, nor a switch for a `break`.
export const jumpsIn = (shape: Shape, loop: Node, body: Node, kinds: ReadonlySet<string>): boolean => {
  const labels = labelsOf(shape, loop)
  const acts = (node: Node, ancestors: readonly Node[]): boolean => {
    if ((node.type !== 'BreakStatement' && node.type !== 'ContinueStatement') || !kinds.has(node.type)) return false
    if (node.label) return labels.has(node.label.name)
    return !ancestors.some((ancestor) => loopTypes.has(ancestor.type) || (node.type === 'BreakStatement' && ancestor.type === 'SwitchStatement'))
  }

  let found = acts(body, [])
  walk(body, ({ node, ancestors, inFunction }) => {
    if (!found && !inFunction && acts(node, ancestors)) found = true
  })
  return found
}

// Whether an `if` with no `else`, put where a statement stands, would take the `else` written after it for another `if`.
// It does when the statement ends the consequent of an `if` that has an `else`, however many loops, labels and `if`s without one lie between.
export const takesElse = (shape: Shape, node: Node): boolean => {
  let at = node
  let { parent, key } = shape.placeOf(at)
  while ((parent.type === 'IfStatement' && !(key === 'consequent' && parent.alternate)) || (key === 'body' && (parent.type === 'LabeledStatement' || (loopTypes.has(parent.type) && parent.type !== 'DoWhileStatement')))) {
    at = parent
    const place = shape.placeOf(at)
    parent = place.parent
    key = place.key
  }

  return parent.type === 'IfStatement'
}

// Where a statement starts with every label written on it, so a block put around it keeps `continue label` naming the loop.
export const labeledStartOf = (shape: Shape, node: Node): number => {
  let start = node.start
  for (let { parent } = shape.placeOf(node); parent.type === 'LabeledStatement'; { parent } = shape.placeOf(parent)) start = parent.start
  return start
}

// Matches a word the file writes, as a name or a key.
export const wordPattern = /[A-Za-z_$][\w$]*/g

// A name for a loop's flag that the file never writes, `once` unless it does, then `once2`, `once3` and on.
export const flagNameOf = (source: string): string => {
  const words = new Set(source.match(wordPattern))
  let name = 'once'
  for (let count = 2; words.has(name); count++) name = `once${count}`
  return name
}

// The places where parentheses around an expression only group it, never belonging to the syntax, as an `if`'s test or a call's arguments do.
const groupingKeys: ReadonlyMap<string, string> = new Map([
  ['VariableDeclarator', 'init'],
  ['ReturnStatement', 'argument'],
  ['AssignmentExpression', 'right'],
  ['Property', 'value'],
  ['ArrayExpression', 'elements'],
  ['TemplateLiteral', 'expressions'],
])

// What can stand where its parentheses stood with nothing changed: a literal, a name, `this`, a template or an array.
const plainTypes: ReadonlySet<string> = new Set(['Literal', 'Identifier', 'ThisExpression', 'TemplateLiteral', 'ArrayExpression'])

// The parentheses around a folded expression, to drop with it where they could only group it and what stays is plain, as `(n < 0 ? 'a' : 'b')` folds to `'b'`.
const groupingOf = (shape: Shape, node: Node, stays: Node): Span | null => {
  const { parent, key } = shape.placeOf(node)
  const isGrouping = groupingKeys.get(parent.type) === key || parent.type === 'BinaryExpression' || parent.type === 'ArrowFunctionExpression'
  if (!isGrouping || !plainTypes.has(stays.type)) return null
  const outer = outerOf(shape, node, parent.start, parent.end)
  return outer.start === node.start ? null : outer
}

// A switch clause folded to nothing, its own lines and all, when nothing can reach it once its label is gone.
export const removedClause = (shape: Shape, clause: Node): Fold => ({ edits: [cut(ownLinesOf(shape.source, clause))], dedents: [] })

// Whether a clause can only be reached by its own label: it is the first, or the clause before it always leaves, so nothing falls into it.
export const isOnlyLabeled = (shape: Shape, clause: Extract<Node, { type: 'SwitchCase' }>): boolean => {
  const { cases } = ofType(shape.placeOf(clause).parent, 'SwitchStatement')
  const before = cases[cases.indexOf(clause) - 1]
  if (!before) return true
  const last = before.consequent.at(-1)
  return last !== undefined && exitTypes.has(last.type)
}

// Whether a clause declares a name written outside it, which its statements must stay to declare.
export const declaresForOthers = (shape: Shape, clause: Extract<Node, { type: 'SwitchCase' }>): boolean => isWrittenOutside(shape, clause, declaredBy(clause.consequent, true))

// Whether a clause is its switch's first, with no clause before it to take its statements once its label is gone.
export const isFirstClause = (shape: Shape, clause: Node): boolean => ofType(shape.placeOf(clause).parent, 'SwitchStatement').cases[0] === clause
