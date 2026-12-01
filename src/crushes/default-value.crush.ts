import { type Node, ofType } from '../utils/ast.ts'
import { type Crush, forksFor, replaced, type Site } from './crush.ts'
import type { Shape } from './fold.ts'

const isOptional = (param: Node): boolean => {
  const held = param.type === 'TSParameterProperty' ? param.parameter : param
  return 'optional' in held && held.optional === true
}

// Whether a default fills a parameter written after an optional one, which TypeScript refuses to leave required.
const followsOptional = (shape: Shape, node: Node): boolean => {
  const place = shape.placeOf(node)
  const param = place.parent.type === 'TSParameterProperty' ? place.parent : node
  const { parent, key } = shape.placeOf(param)
  if (key !== 'params') return false
  const params: Node[] = 'params' in parent ? parent.params : []
  return params.slice(0, params.indexOf(param)).some(isOptional)
}

// Drops a default value from a parameter or a destructured binding, leaving its name.
export const defaultValue: Crush = {
  name: 'default-value',
  decisionKinds: ['valueDefault'],
  sitesIn: ({ source, forks, shape }) => {
    return forksFor(defaultValue, forks).flatMap((decision): Site[] => {
      const node = ofType(decision.node, 'AssignmentPattern')
      if (followsOptional(shape, node)) return []
      return [replaced(decision, 'default', false, node, source.slice(node.left.start, node.left.end))]
    })
  },
}
