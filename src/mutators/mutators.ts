import { arithmeticOperator } from './arithmetic-operator.mutator.ts'
import { arrayDeclaration } from './array-declaration.mutator.ts'
import { arrowFunction } from './arrow-function.mutator.ts'
import { assignmentOperator } from './assignment-operator.mutator.ts'
import { awaitExpression } from './await-expression.mutator.ts'
import { bitwiseOperator } from './bitwise-operator.mutator.ts'
import { blockStatement } from './block-statement.mutator.ts'
import { booleanLiteral } from './boolean-literal.mutator.ts'
import { coercion } from './coercion.mutator.ts'
import { conditionalExpression } from './conditional-expression.mutator.ts'
import { disposal } from './disposal.mutator.ts'
import { emptyDestructuring } from './empty-destructuring.mutator.ts'
import { emptyReturn } from './empty-return.mutator.ts'
import { equalityOperator } from './equality-operator.mutator.ts'
import { loopExit } from './loop-exit.mutator.ts'
import { methodExpression } from './method-expression.mutator.ts'
import { missingLookup } from './missing-lookup.mutator.ts'
import type { Mutator, Part } from './mutator.ts'
import { nestedCondition } from './nested-condition.mutator.ts'
import { numberLiteral } from './number-literal.mutator.ts'
import { objectLiteral } from './object-literal.mutator.ts'
import { oddNumber } from './odd-number.mutator.ts'
import { operandDeletion } from './operand-deletion.mutator.ts'
import { outcome } from './outcome.mutator.ts'
import { plainAssignment } from './plain-assignment.mutator.ts'
import { powerOperator } from './power-operator.mutator.ts'
import { privateBrand } from './private-brand.mutator.ts'
import { regex } from './regex.mutator.ts'
import { shortIteration } from './short-iteration.mutator.ts'
import { stringLiteral } from './string-literal.mutator.ts'
import { switchDefault } from './switch-default.mutator.ts'
import { syncIteration } from './sync-iteration.mutator.ts'
import { thrownCall } from './thrown-call.mutator.ts'
import { unaryOperator } from './unary-operator.mutator.ts'
import { unboundCall } from './unbound-call.mutator.ts'
import { updateOperator } from './update-operator.mutator.ts'
import { yieldValue } from './yield-value.mutator.ts'

// Every wired mutator, StrykerJS's in its alphabetical order first, then the CFG's, PIT's and mutmut's; the not-wired files stay out.
export const mutators: readonly Mutator[] = [
  arithmeticOperator,
  arrayDeclaration,
  arrowFunction,
  assignmentOperator,
  blockStatement,
  booleanLiteral,
  conditionalExpression,
  equalityOperator,
  methodExpression,
  objectLiteral,
  regex,
  stringLiteral,
  unaryOperator,
  updateOperator,
  awaitExpression,
  coercion,
  disposal,
  emptyDestructuring,
  missingLookup,
  oddNumber,
  privateBrand,
  shortIteration,
  switchDefault,
  thrownCall,
  unboundCall,
  yieldValue,
  numberLiteral,
  bitwiseOperator,
  emptyReturn,
  plainAssignment,
  powerOperator,
  loopExit,
  nestedCondition,
  outcome,
  syncIteration,
  operandDeletion,
]

// StrykerJS's mutators, whose edits stand over the same edit from one of crush's own.
export const strykerMutatorNames: ReadonlySet<string> = new Set(mutators.filter(({ source }) => source === 'stryker').map(({ name }) => name))

// A rule with the name of the mutator it belongs to.
type NamedPart = Part & { name: string }

const named = mutators.flatMap(({ name, parts }) => parts.map((part): NamedPart => ({ ...part, name })))

// The rules for every type, which alone run at a type no rule names.
const everyType = named.filter(({ type }) => type === null)

// Each node type's rules, with the rules for every type among them, in the order the mutators and their rules are listed.
const partsByType: ReadonlyMap<string, NamedPart[]> = new Map([...new Set(named.map(({ type }) => type).filter((type) => type !== null))].map((type) => [type, named.filter((part) => part.type === null || part.type === type)]))

// The rules a visit of a node of this type runs, so a visit tries no rule for another type.
export const partsAt = (type: string): NamedPart[] => partsByType.get(type) ?? everyType
