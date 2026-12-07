import type { Context } from '../../mutators/mutator.ts'
import type { Edit } from './normalize.ts'
import { decidesPerItem, inForkTest, isDiagnostic } from './rules.ts'
import { portNames, spanKey } from './sides.ts'

// Which tool made the mutant the other lacks.
export type Side = 'stryker' | 'crush'

// One unmatched mutant with the contexts crush's walk gives its mutators at its span, ancestors copied out of the walk.
export type Site = { edit: Edit; side: Side; contexts: Context[] }

// A difference crush makes on purpose: the side and mutators it touches, why, the crush code that makes it, and which contexts it explains.
export type Intended = { name: string; side: Side; mutators: ReadonlySet<string>; reason: string; cite: string; applies: (context: Context) => boolean }

const strictEqualities: ReadonlySet<string> = new Set(['===', '!=='])

const forkSideParents: ReadonlySet<string> = new Set(['IfStatement', 'WhileStatement', 'DoWhileStatement', 'ForStatement', 'ForOfStatement', 'ForInStatement'])

type PairInput = { stryker: readonly Edit[]; crush: readonly Edit[]; arrows: ReadonlyMap<string, string> }

type PairOutput = { paired: number; stryker: Edit[]; crush: Edit[] }

// Crush replaces only an arrow's body with `undefined`, keeping its parameters and `async`, where StrykerJS writes `() => undefined` over the whole arrow (arrow-function.mutator.ts).
// The two count as one intended mutant only when both exist, the arrow's span mapping to its body's, so a mutant either side lacks stays a port bug.
export const pairArrowBodies = ({ stryker, crush, arrows }: PairInput): PairOutput => {
  const bodies = new Map<string, Edit[]>()
  for (const edit of crush) {
    if (edit.mutator !== 'ArrowFunction' || edit.mutant.replacement !== 'undefined') continue
    const key = spanKey(edit.mutant)
    const list = bodies.get(key)
    if (list) list.push(edit)
    else bodies.set(key, [edit])
  }

  const taken = new Set<Edit>()
  const unpaired: Edit[] = []
  for (const edit of stryker) {
    const body = edit.mutator === 'ArrowFunction' ? arrows.get(spanKey(edit.mutant)) : undefined
    const partner = body === undefined ? undefined : bodies.get(body)?.find((candidate) => !taken.has(candidate))
    if (partner) taken.add(partner)
    else unpaired.push(edit)
  }

  return { paired: taken.size, stryker: unpaired, crush: crush.filter((edit) => !taken.has(edit)) }
}

const intended: readonly Intended[] = [
  {
    name: 'fork-test',
    side: 'stryker',
    mutators: new Set(['ConditionalExpression']),
    reason: 'An if, loop or ternary test is forced each way by the fork pass, so its boolean expressions are not forced again.',
    cite: 'src/mutators/conditional-expression.mutator.ts inForkTest',
    applies: (context) => inForkTest(context),
  },
  {
    name: 'fork-test-not',
    side: 'stryker',
    mutators: new Set(['BooleanLiteral']),
    reason: 'A `!` inside a fork test is already forced by the fork pass, so it keeps its `!`.',
    cite: 'src/mutators/boolean-literal.mutator.ts inForkTest',
    applies: (context) => context.node.type === 'UnaryExpression' && inForkTest(context),
  },
  {
    name: 'fork-test-strict-string',
    side: 'stryker',
    mutators: new Set(['StringLiteral']),
    reason: 'A string compared with `===` or `!==` inside a fork test is told apart by forcing the test.',
    cite: 'src/mutators/string-literal.mutator.ts strictEqualities and inForkTest',
    applies: (context) => context.parent.type === 'BinaryExpression' && strictEqualities.has(context.parent.operator) && inForkTest(context),
  },
  {
    name: 'fork-side-block',
    side: 'stryker',
    mutators: new Set(['BlockStatement']),
    reason: 'A fork or loop side is removed whole by force-fork and loop-once, so its block is not emptied again.',
    cite: 'src/mutators/block-statement.mutator.ts sideParents',
    applies: ({ parent }) => forkSideParents.has(parent.type),
  },
  {
    name: 'private-field-constructor',
    side: 'stryker',
    mutators: new Set(['BlockStatement']),
    reason: "A derived constructor stays when its class initializes any field, private ones included, which Babel's ClassProperty check misses, since the field code runs right after `super()`.",
    cite: 'src/mutators/block-statement.mutator.ts hasField',
    applies: ({ ancestors }): boolean => {
      const method = ancestors.at(-2)
      const classBody = ancestors.at(-3)
      if (!method || !classBody || !('kind' in method) || method.kind !== 'constructor' || classBody.type !== 'ClassBody') return false
      return classBody.body.some((member) => member.type === 'PropertyDefinition' && member.value !== null)
    },
  },
  {
    name: 'string-key',
    side: 'stryker',
    mutators: new Set(['StringLiteral']),
    reason: "A string key names a slot, a method's included, so renaming it is left alone.",
    cite: "src/mutators/string-literal.mutator.ts key === 'key'",
    applies: ({ key }) => key === 'key',
  },
  {
    name: 'decorator',
    side: 'crush',
    mutators: portNames,
    reason: 'A decorator and its arguments run when the class is defined, so crush mutates them, where StrykerJS skips every decorator whole; nothing checks crush mutants in these spans.',
    cite: 'src/utils/ast.ts walkTree, which visits Decorator children like any runtime node',
    applies: ({ node, ancestors }) => [...ancestors, node].some((above) => above.type === 'Decorator'),
  },
  {
    name: 'for-update',
    side: 'stryker',
    mutators: new Set(['UpdateOperator']),
    reason: "A for loop's own counter is left to loop-once, which already runs the loop at most once.",
    cite: "src/mutators/update-operator.mutator.ts context.key === 'update'",
    applies: ({ key }) => key === 'update',
  },
  {
    name: 'diagnostic-string',
    side: 'stryker',
    mutators: new Set(['StringLiteral']),
    reason: 'A string only a person reads, inside an error or handed to a parameter read only to build one, holds no behavior.',
    cite: 'src/mutators/string-literal.mutator.ts isDiagnostic',
    applies: isDiagnostic,
  },
  {
    name: 'tagged-template',
    side: 'stryker',
    mutators: new Set(['StringLiteral']),
    reason: "A tagged template's text is the tag's input, not a string, so it is left alone.",
    cite: "src/mutators/string-literal.mutator.ts context.key === 'quasi'",
    applies: ({ key }) => key === 'quasi',
  },
  {
    name: 'per-item-callback',
    side: 'stryker',
    mutators: new Set(['ArrowFunction']),
    reason: "A per-item callback's answer is forced each way by the callback crush, so its arrow is not replaced.",
    cite: 'src/mutators/arrow-function.mutator.ts decidesPerItem',
    applies: ({ parent }) => decidesPerItem(parent),
  },
  {
    name: 'logical-operator-crushed',
    side: 'stryker',
    mutators: new Set(['LogicalOperator']),
    reason: 'Crush has no LogicalOperator port: force-fork forces each logical operand each way and drop-operand removes each, which tell apart what swapping the operator would; nothing compares those crushes with these mutants.',
    cite: 'src/crushes/force-fork.crush.ts and src/crushes/drop-operand.crush.ts',
    applies: ({ node }) => node.type === 'LogicalExpression',
  },
  {
    name: 'optional-chaining-crushed',
    side: 'stryker',
    mutators: new Set(['OptionalChaining']),
    reason: 'Crush has no OptionalChaining port: the optional-chain crush forces each optional link present and absent, zero-argument optional calls included; nothing compares that crush with these mutants.',
    cite: 'src/crushes/optional-chain.crush.ts',
    applies: ({ node }) => (node.type === 'MemberExpression' || node.type === 'CallExpression') && node.optional,
  },
  {
    name: 'runtime-type-expression',
    side: 'crush',
    mutators: portNames,
    reason: 'The value under `as` and an enum member run, so crush mutates them, where StrykerJS skips a TSAsExpression or TSEnumDeclaration whole; nothing checks crush mutants in these spans.',
    cite: 'src/utils/ast.ts runtimeTypes',
    applies: ({ node, ancestors }) => [...ancestors, node].some((above) => above.type === 'TSAsExpression' || above.type === 'TSEnumDeclaration'),
  },
]

// The first intended difference explaining a site, or null for a port bug.
export const explain = ({ edit, side, contexts }: Site): Intended | null => intended.find((entry) => entry.side === side && entry.mutators.has(edit.mutator) && contexts.some(entry.applies)) ?? null
