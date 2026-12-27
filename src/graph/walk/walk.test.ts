import { describe, expect, it } from 'vite-plus/test'
import type { Node } from '../../utils/ast.ts'
import { itemAt } from '../../utils/lookup.ts'
import { parsedOf } from '../../utils/ast.testing.ts'
import { noFaults } from '../../utils/faults.ts'
import { type Listener, walkFile } from './walk.ts'

// A listener writing each event it hears as its name, the event, the node's type, its parent's type and whether it is runtime code.
const loggerOf = (name: string, log: string[]): Listener => {
  const line = (event: string, node: Node, parent: Node, isRuntime: boolean): string => `${name} ${event} ${node.type} in ${parent.type}${isRuntime ? '' : ' type'}`
  return {
    enter: (node, parent, _key, isRuntime) => log.push(line('enter', node, parent, isRuntime)),
    exit: (node, parent, _key, isRuntime) => log.push(line('exit', node, parent, isRuntime)),
  }
}

describe(
  'walkFile',
  {
    meta: {
      justifies: [
        {
          id: 'tell|src/graph/walk/walk.ts|walkFile|0|step.item >= value.length',
          basis: '9cee6ef94449a44265fba237a2905e607a1808bfa19377f068053576e95ce1f6',
          reason: 'the place just past the end of a list holds no node, so moving on from there or one place later walks the same nodes',
        },
      ],
    },
  },
  () => {
    it('tells the listeners in order on entering a node and in reverse on leaving it, the root its own parent and a type no runtime code', { meta: { steps: 113 } }, () => {
      // Arrange
      const log: string[] = []
      const parsed = parsedOf('a as T', 'a.ts')

      // Act
      walkFile(parsed.program, noFaults(), [loggerOf('1', log), loggerOf('2', log)])

      // Assert
      expect(log).toEqual([
        '1 enter Program in Program',
        '2 enter Program in Program',
        '1 enter ExpressionStatement in Program',
        '2 enter ExpressionStatement in Program',
        '1 enter TSAsExpression in ExpressionStatement',
        '2 enter TSAsExpression in ExpressionStatement',
        '1 enter Identifier in TSAsExpression',
        '2 enter Identifier in TSAsExpression',
        '2 exit Identifier in TSAsExpression',
        '1 exit Identifier in TSAsExpression',
        '1 enter TSTypeReference in TSAsExpression type',
        '2 enter TSTypeReference in TSAsExpression type',
        '1 enter Identifier in TSTypeReference type',
        '2 enter Identifier in TSTypeReference type',
        '2 exit Identifier in TSTypeReference type',
        '1 exit Identifier in TSTypeReference type',
        '2 exit TSTypeReference in TSAsExpression type',
        '1 exit TSTypeReference in TSAsExpression type',
        '2 exit TSAsExpression in ExpressionStatement',
        '1 exit TSAsExpression in ExpressionStatement',
        '2 exit ExpressionStatement in Program',
        '1 exit ExpressionStatement in Program',
        '2 exit Program in Program',
        '1 exit Program in Program',
      ])
    })

    it('walks every item of a list in order, past a hole, and a tree deeper than the call stack whole', { meta: { steps: 150156, stepsReason: 'only a tree deeper than recursion survives shows the walk keeps its own stack' } }, () => {
      // Arrange
      const deep = parsedOf(`${'!'.repeat(10_000)}a`, 'a.ts')
      const listed = parsedOf('[a, , b]', 'a.ts')
      const names: string[] = []
      let entered = 0
      // oxlint-disable-next-line no-return-assign -- a listener's answer is dropped.
      const counter: Listener = { enter: () => (entered += 1), exit: () => undefined }
      const namer: Listener = { enter: (node) => (node.type === 'Identifier' ? names.push(node.name) : 0), exit: () => undefined }

      // Act
      walkFile(deep.program, noFaults(), [counter])
      walkFile(listed.program, noFaults(), [namer])

      // Assert
      expect([entered, names]).toEqual([10_003, ['a', 'b']])
    })

    it('records a node whose child keys it cannot name as a fault and walks on', { meta: { steps: 70 } }, () => {
      // Arrange
      const parsed = parsedOf('a; b', 'a.ts')
      Reflect.set(itemAt(parsed.program.body, 0), 'type', 'Unknown')
      const faults = noFaults()
      const types: string[] = []
      const typer: Listener = { enter: (node) => types.push(node.type), exit: () => undefined }

      // Act
      walkFile(parsed.program, faults, [typer])

      // Assert
      expect([faults.error?.message, types]).toEqual(['no child keys of a node', ['Program', 'Unknown', 'ExpressionStatement', 'Identifier']])
    })
  },
)
