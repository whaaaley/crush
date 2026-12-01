import { tokenAt, type Visit } from '../utils/ast.ts'
import { type Decide, objectNameOf, propertyNameOf } from './decide.ts'

const notFoundMethods: ReadonlySet<string> = new Set(['find', 'findLast', 'findIndex', 'findLastIndex', 'indexOf', 'lastIndexOf', 'at', 'get', 'match', 'exec'])
const oddGlobals: ReadonlySet<string> = new Set(['parseInt', 'parseFloat', 'Number'])
const oddMathMethods: ReadonlySet<string> = new Set(['max', 'min'])
const plainOperators: ReadonlySet<string> = new Set(['===', '!==', 'in', 'instanceof'])
const coercingUnaries: ReadonlySet<string> = new Set(['+', '-', '~'])

// The values that can come back unusual: a coerced operand, a lookup that finds nothing, an odd number, an awaited or yielded value, and the rest.
export const values = ({ node, parent, ancestors }: Visit, { add, isParameter, source, comments }: Decide): void => {
  switch (node.type) {
    case 'MemberExpression':
      if (node.property.type === 'PrivateIdentifier') add('privateBrand', node.property.start, node, node.object)
      return
    case 'CallExpression': {
      const { callee } = node
      const method = propertyNameOf(callee)
      if (notFoundMethods.has(method)) add('notFound', callee.end, node, node)
      const isOdd = callee.type === 'Identifier' ? oddGlobals.has(callee.name) : objectNameOf(callee) === 'Math' && oddMathMethods.has(method)
      if (isOdd) add('oddResult', callee.end, node, node)
      if (callee.type === 'Identifier' && isParameter(callee.name, ancestors)) add('dispatch', callee.end, node, node)
      return
    }
    // Strict equality reads its operands as they are, and `in` and `instanceof` throw rather than coerce.
    case 'BinaryExpression':
      if (!plainOperators.has(node.operator)) add('coerce', tokenAt({ source, comments, token: node.operator, from: node.left.end, to: node.right.start }), node, node)
      return
    case 'UnaryExpression':
      // A sign on a literal, as `-1`, is a number already, so it calls no `valueOf`.
      if (coercingUnaries.has(node.operator) && node.argument.type !== 'Literal') add('coerce', node.start, node, node)
      return
    case 'UpdateExpression':
      return add('coerce', node.start, node, node)
    case 'TemplateLiteral':
      if (node.expressions.length && parent.type !== 'TaggedTemplateExpression') add('coerce', node.start, node, node)
      return
    case 'AwaitExpression':
      return add('await', node.start, node, node)
    case 'YieldExpression':
      return add('yield', node.start, node, node)
    case 'ObjectPattern':
      return add('destructure', node.start, node, node)
    case 'TSNonNullExpression':
      return add('nonNull', node.expression.end, node, node.expression)
    case 'ClassDeclaration':
    case 'ClassExpression': {
      const { superClass } = node
      if (!superClass) return
      add('classHeritage', superClass.start, node, superClass)
      const constructor = node.body.body.find((member) => member.type === 'MethodDefinition' && member.kind === 'constructor')
      if (constructor) add('superCall', constructor.start, constructor, constructor)
      return
    }
    case 'VariableDeclaration':
      if (node.kind === 'using' || node.kind === 'await using') add('dispose', node.start, node, node)
      return
  }
}
