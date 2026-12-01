import { visitorKeys } from 'oxc-parser'
import { holdsRuntime, type Node } from '../../utils/ast.ts'
import { type Faults, heldOr } from '../../utils/faults.ts'

// What a walk tells about each node as it enters and leaves it: the node's parent, the child key holding it, and whether it is runtime code.
export type Listener = { enter: (node: Node, parent: Node, key: string, isRuntime: boolean) => void; exit: (node: Node, parent: Node, key: string, isRuntime: boolean) => void }

// One node of the walk, entered before its children and left once they are done.
type Step = { node: Node; parent: Node; key: string; isRuntime: boolean; keys: string[]; slot: number; item: number }

const noKeys: string[] = []

// visitorKeys name only child slots, and each holds a node, an array of nodes, or nothing.
const isNode = (value: unknown): value is Node => Boolean(value)

// One walk tells every listener of every node by oxc's child keys, type-only ones included, as ESLint walked them, the root being its own parent.
// Listeners are told in order on entering and in reverse on leaving, so each sees its own nodes nest.
// It keeps its own stack, so a tree deeper than the call stack is walked whole.
export const walkFile = (program: Node, faults: Faults, listeners: readonly Listener[]): void => {
  const leaving = listeners.toReversed()
  const open: Step[] = []
  const enter = (node: Node, parent: Node, key: string, isRuntime: boolean): Step => {
    for (const listener of listeners) listener.enter(node, parent, key, isRuntime)
    return { node, parent, key, isRuntime, keys: heldOr(faults, visitorKeys[node.type], noKeys, 'child keys of a node'), slot: 0, item: 0 }
  }

  let step: Step | undefined = enter(program, program, program.type, true)
  while (step) {
    const childKey: string | undefined = step.keys[step.slot]
    if (childKey === undefined) {
      for (const listener of leaving) listener.exit(step.node, step.parent, step.key, step.isRuntime)
      step = open.pop()
      continue
    }

    const value: unknown = Reflect.get(step.node, childKey)
    const child: unknown = Array.isArray(value) ? value[step.item] : value
    step.item += 1
    if (!Array.isArray(value) || step.item >= value.length) {
      step.slot += 1
      step.item = 0
    }

    if (isNode(child)) {
      open.push(step)
      step = enter(child, step.node, childKey, step.isRuntime && holdsRuntime(child))
    }
  }
}
