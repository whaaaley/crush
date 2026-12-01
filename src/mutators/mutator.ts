import { type Node, type NodeOf, ofType, itemAt, type Parsed, tokenAt, type Visit } from '../utils/ast.ts'

// How the instrumenter switches a mutant in: an expression beside its original, a block or a run of statements skipped, or a `using` binding's resource left unregistered.
export type Kind = 'expression' | 'block' | 'statements' | 'disposal'

// One mutant: the span it replaces, the text it puts there, and how it is switched in.
export type Mutation = { start: number; end: number; replacement: string; kind: Kind }

// Groups an expression for the switch and the report.
export const groupedOf = (replacement: string): string => `(${replacement})`

export const groupedBooleanReplacements: ReadonlySet<string> = new Set(['true', 'false'].map(groupedOf))

// Every program of the project by its path, which a mutator follows an import into.
export type Project = ReadonlyMap<string, Parsed['program']>

// A visit with its file's source, comments and path, the project around it, and the node defining each identifier's variable.
export type Context = Visit & { source: string; comments: Parsed['comments']; path: string; project: Project; bindings: ReadonlyMap<Node, Node> }

// Where a mutator comes from: StrykerJS, a CFG decision kind, PIT, mutmut, Laurent et al., or crush's own.
type Source = 'stryker' | 'cfg' | 'pit' | 'mutmut' | 'laurent' | 'crush'

// One rule: the node type it applies to, null for every type, and the mutants it makes at a visit of that type.
export type Part = { type: Node['type'] | null; mutate: (context: Context) => Mutation[] }

// One mutator: its name, where it comes from, and its rules in the order their mutants are listed.
export type Mutator = { name: string; source: Source; parts: Part[] }

// A rule for one node type, handed the node already narrowed, so no mutator tests a type itself.
export const on = <T extends Node['type']>(type: T, mutate: (node: NodeOf<T>, context: Context) => Mutation[]): Part => ({ type, mutate: (context) => mutate(ofType(context.node, type), context) })

// The mutants one mutator makes at one visit, for a caller that holds no index of the rules by node type.
export const mutationsOf = (mutator: Mutator, context: Context): Mutation[] => mutator.parts.filter(({ type }) => type === null || type === context.node.type).flatMap(({ mutate }) => mutate(context))

export const text = (source: string, node: Node): string => source.slice(node.start, node.end)

// Whether two characters written side by side read as one token, as `-` and `-` make `--` and `/` before `/` or `*` opens a comment.
const fuses = (before: string, after: string): boolean => ((before === '+' || before === '-') && before === after) || (before === '/' && (after === '/' || after === '*'))

// Two pieces of code joined, with a space between where their touching characters would otherwise read as one token.
export const joined = (before: string, after: string): string => `${before}${fuses(before.charAt(before.length - 1), after.charAt(0)) ? ' ' : ''}${after}`

// A wrap inside an optional chain would break its short circuit, so a site on the chain's spine covers the whole chain.
// The replacement is spaced from the source on either side of its span where it would otherwise fuse with it, as `-` before a new `-a`.
export const replace = (context: Context, node: Node, replacement: string): Mutation => {
  const { source, chain } = context
  const outer = chain ?? node
  const written = `${source.slice(outer.start, node.start)}${replacement}${source.slice(node.end, outer.end)}`
  const before = fuses(source.charAt(outer.start - 1), written.charAt(0)) ? ' ' : ''
  const after = fuses(written.charAt(written.length - 1), source.charAt(outer.end)) ? ' ' : ''
  return { start: outer.start, end: outer.end, replacement: `${before}${written}${after}`, kind: 'expression' }
}

// Replaces the first `token` at or after `from` inside the node's text that no comment holds, never fusing the swap with a neighbor.
export const splice = (context: Context, node: Node, from: number, token: string, swap: string): Mutation => {
  const { source, comments } = context
  const raw = text(source, node)
  const at = tokenAt({ source, comments, token, from, to: node.end }) - node.start
  return replace(context, node, joined(joined(raw.slice(0, at), swap), raw.slice(at + token.length)))
}

// An operand's full text, its parentheses included, which the parser leaves outside the operand's own span.
// A prefix operand runs from after the operator to the node's end, a postfix one from the node's start to before the operator.
export const operandOf = (source: string, node: Node, operator: string, isPrefix: boolean): string => (isPrefix ? source.slice(node.start + operator.length, node.end) : source.slice(node.start, node.end - operator.length))

// A run of statements replaced whole, which no chain widens.
export const statement = (node: Node, replacement: string): Mutation => ({ start: node.start, end: node.end, replacement, kind: 'statements' })

// Only a template or a string Literal holds text, and only a Literal carries a string `value`.
export const holdsText = (node: Node): boolean => node.type === 'TemplateLiteral' || (node.type === 'Literal' && typeof node.value === 'string')

const forkTypes: ReadonlySet<string> = new Set(['IfStatement', 'ConditionalExpression', 'WhileStatement', 'DoWhileStatement', 'ForStatement'])

// The path from the root down to the visited node, each step beside the one under it.
const stepsOf = ({ ancestors, node }: Context): [Node, Node][] => {
  const path = [...ancestors, node]
  return path.slice(1).map((child, index): [Node, Node] => [itemAt(path, index), child])
}

// Whether the node sits inside a fork's test, where the fork pass already forces every value the test reads.
export const inForkTest = (context: Context): boolean => stepsOf(context).some(([above, below]) => forkTypes.has(above.type) && 'test' in above && above.test === below)

// Whether the step below is one side of the step above, its consequent, alternate or body.
const holdsOnASide = (above: Node, below: Node): boolean => ('consequent' in above && above.consequent === below) || ('alternate' in above && above.alternate === below) || ('body' in above && above.body === below)

// Whether the node sits inside one side of a fork or loop, which force-fork and loop-once already remove whole.
export const inForkSide = (context: Context): boolean => stepsOf(context).some(([above, below]) => (forkTypes.has(above.type) || above.type === 'ForOfStatement' || above.type === 'ForInStatement') && holdsOnASide(above, below))
