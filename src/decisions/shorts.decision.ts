import { type Node, ofType, tokenAt, type Visit } from '../utils/ast.ts'
import { type Decide, type Probe, probeOf, readsPlainly } from './decide.ts'

const logicalAssignments: ReadonlySet<string> = new Set(['&&=', '||=', '??='])

type Split = { start: number; end: number; left: Node; right: Node }

// A short-circuit or logical assignment splits at its operator, its left side the value it decides by.
const splitOf = ({ start, end, left, right }: Split, operator: Probe['operator'], reference: Probe['reference']): Probe => ({
  start,
  end,
  operator,
  leftStart: left.start,
  leftEnd: left.end,
  rightStart: right.start,
  rightEnd: right.end,
  discriminant: '',
  reference,
})

// A logical assignment the instrumenter can write back: a plain read, or a computed member whose object and key it captures once.
const assignProbeOf = (node: Extract<Visit['node'], { type: 'AssignmentExpression' }>, operator: Probe['operator']): Probe | undefined => {
  const { left } = node
  // Only a member carries `computed`, so reading it alone tells a computed member from every other target.
  if ('computed' in left && left.computed === true) {
    const member = ofType(left, 'MemberExpression')
    return splitOf(node, operator, { objectStart: member.object.start, objectEnd: member.object.end, propertyStart: member.property.start, propertyEnd: member.property.end })
  }
  return readsPlainly(left) ? splitOf(node, operator, null) : undefined
}

// An optional call through a member keeps its receiver, so it is read as a method; any other callee is read as a value.
const callProbeOf = (callee: Visit['node'], source: Decide['source'], comments: Decide['comments']): Probe => {
  const member = callee.type === 'ChainExpression' ? callee.expression : callee
  if (member.type !== 'MemberExpression') return probeOf('optional', callee, '')
  // ESTree omits grouping parentheses from the receiver's span. Split at the member operator so the group closes on the receiver.
  const token = member.optional ? '?.' : member.computed ? '[' : '.'
  const leftEnd = tokenAt({ source, comments, token, from: member.object.end, to: member.property.start })
  return { ...probeOf('method', callee, ''), leftStart: member.object.start, leftEnd, rightStart: leftEnd, rightEnd: leftEnd }
}

// The forks that skip part of an expression: short-circuits, logical assignments, optional chains and default values.
export const shorts = ({ node }: Visit, { add, isChained, source, comments }: Decide): void => {
  const operatorAt = (token: string, left: Node, right: Node): number => tokenAt({ source, comments, token, from: left.end, to: right.start })
  switch (node.type) {
    // `&&` runs its right side on its true side, where `||` and `??` run it on their false side.
    case 'LogicalExpression':
      if (!isChained(node)) add('short', operatorAt(node.operator, node.left, node.right), node, node.left, { node: node.right, side: node.operator === '&&' }, splitOf(node, node.operator, null))
      return
    case 'AssignmentExpression':
      if (logicalAssignments.has(node.operator)) {
        add(
          'logicalAssign',
          operatorAt(node.operator, node.left, node.right),
          node,
          node.left,
          { node: node.right, side: node.operator === '&&=' },
          assignProbeOf(node, node.operator === '&&=' ? '&&=' : node.operator === '||=' ? '||=' : '??='),
        )
      }

      return
    // An optional chain's true side is its object present, as `??` reads presence, which runs the rest of the chain.
    case 'MemberExpression':
      if (node.optional) add('optional', operatorAt('?.', node.object, node.property), node, node.object, { node: node.property, side: true }, probeOf('optional', node.object, ''))
      return
    // A call with no argument still forks on its callee, its true side the call itself, so a zero-argument `cleanup?.()` is judged too.
    case 'CallExpression': {
      const [firstArgument] = node.arguments
      if (node.optional) add('optional', tokenAt({ source, comments, token: '?.', from: node.callee.end, to: node.end }), node, node.callee, firstArgument && { node: firstArgument, side: true }, callProbeOf(node.callee, source, comments))
      return
    }
    // A default's true side is the value arriving undefined, which runs the default.
    case 'AssignmentPattern':
      return add('valueDefault', node.start, node, node.left, { node: node.right, side: true }, probeOf('value', node.right, ''))
  }
}
