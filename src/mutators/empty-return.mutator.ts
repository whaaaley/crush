import { type Node, present } from '../utils/ast.ts'
import { type Context, type Mutation, type Mutator, inForkSide, on, replace } from './mutator.ts'

const functionTypes: ReadonlySet<string> = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

// PIT picks each empty value from the declared return type, so crush reads only a written annotation, having no checker.
// A boolean has no empty value, so it takes both, as PIT's TRUE_RETURNS and FALSE_RETURNS do.
const emptiesOf = (fn: Node): string[] => {
  switch ('returnType' in fn ? fn.returnType?.typeAnnotation.type : undefined) {
    case 'TSNumberKeyword':
      return ['0']
    case 'TSStringKeyword':
      return ["''"]
    case 'TSBooleanKeyword':
      return ['true', 'false']
    case 'TSArrayType':
      return ['[]']
  }
  return []
}

// A return takes its nearest function's annotation.
const returned = on('ReturnStatement', (node, context) => {
  const { argument } = node
  if (!argument || inForkSide(context)) return []
  const fn = present(context.ancestors.findLast((ancestor) => functionTypes.has(ancestor.type)))
  return emptiesOf(fn).map((empty) => replace({ ...context, chain: null }, argument, empty))
})

// An arrow's expression body takes its own arrow's annotation; only an arrow's `expression` flag is ever exactly true.
const bodied = (context: Context): Mutation[] => {
  const { node, parent, key } = context
  if (parent.type !== 'ArrowFunctionExpression' || !parent.expression || key !== 'body' || inForkSide(context)) return []
  return emptiesOf(parent).map((empty) => replace(context, node, empty))
}

// A returned value becomes its type's empty value, except inside a fork side, which force-fork already removes whole.
export const emptyReturn: Mutator = { name: 'EmptyReturn', source: 'pit', parts: [returned, { type: null, mutate: bodied }] }
