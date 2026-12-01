import { type Node, present } from '../utils/ast.ts'
import { type Mutator, inForkTest, on, replace, text } from './mutator.ts'

const coercions: ReadonlySet<string> = new Set(['String', 'Number', 'Boolean'])
const functionTypes: ReadonlySet<string> = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'])

// A call's own function: the arrow it is the body of, or the function a return of it leaves.
const ownerOf = (parent: Parameters<typeof inForkTest>[0]['parent'], ancestors: Parameters<typeof inForkTest>[0]['ancestors']): Node | undefined => {
  return parent.type === 'ReturnStatement' ? ancestors.findLast((ancestor) => functionTypes.has(ancestor.type)) : parent
}

// `String(x)`, `Number(x)` or `Boolean(x)` becomes `x`, except inside a fork test, where the test reads the value as a boolean either way.
// A type guard's result must stay a boolean, so `Boolean(x)` it gives has no mutant that compiles.
export const coercion: Mutator = {
  name: 'Coercion',
  source: 'cfg',
  parts: [
    on('CallExpression', (node, context) => {
      const { parent, ancestors, source } = context
      const name = node.callee.type === 'Identifier' ? node.callee.name : ''
      const [only, ...rest] = node.arguments
      if (!coercions.has(name) || inForkTest(context) || !only || only.type === 'SpreadElement' || rest.length) return []
      const owner = present(ownerOf(parent, ancestors))
      const isGuard = 'returnType' in owner && owner.returnType?.typeAnnotation.type === 'TSTypePredicate'
      if (name === 'Boolean' && isGuard) return []
      return [replace(context, node, text(source, only))]
    }),
  ],
}
