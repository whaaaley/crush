import { bindingKey, functionKey } from './keys.ts'
import type { Graph, Paths } from '../cfg/paths.ts'

// One read of a declared name by the function holding it, both by the graph's keys.
export type OwnRead = { from: string; to: string }

const functionTypes: ReadonlySet<string> = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

// What keeps a function's segments from telling whether a read ran: a `try`, where a call can throw past the read and the function still return, and an `accessor` field, whose value ESLint's code paths take for the function's own code.
const unclearTypes: ReadonlySet<string> = new Set(['TryStatement', 'AccessorProperty'])

// Whether a function can return without passing any of the segments, which a read none of its code reaches is outside of too.
const canReturnPast = ({ segments, initial, returned }: Graph, passed: ReadonlySet<string>): boolean => {
  const nextOf = new Map(segments.map(({ id, next }) => [id, next]))
  const ends = new Set(returned)
  const seen = new Set([initial])
  const pending = [initial]
  for (let at = pending.pop(); at !== undefined; at = pending.pop()) {
    if (passed.has(at)) continue
    if (ends.has(at)) return true
    for (const next of nextOf.get(at) ?? []) {
      if (seen.has(next)) continue
      seen.add(next)
      pending.push(next)
    }
  }

  return false
}

// The reads each function of a file makes on every way to its return, so any call that returned made them.
// The module and a class field's value have code paths of their own, which no call returns from, and the module's starts where its first function may.
export const certainReadsOf = (path: string, { graphs, exits, references }: Pick<Paths, 'graphs' | 'exits' | 'references'>): OwnRead[] => {
  const isClear = ({ segments }: Graph): boolean => !segments.some(({ nodes }) => nodes.some(({ type }) => unclearTypes.has(type)))
  const functions = graphs.filter((graph) => functionTypes.has(graph.root.type) && isClear(graph))
  const graphOf = new Map(functions.flatMap((graph) => graph.segments.map(({ id }) => [id, graph] as const)))
  // Every segment a function reads one name in, since each side of a fork may hold a read of its own.
  const readIn = new Map<Graph, Map<number, Set<string>>>()
  for (const { identifier, definition, isRead } of references) {
    const segments = exits.get(identifier) ?? []
    const graph = graphOf.get(segments[0] ?? '')
    if (!isRead || !graph) continue
    const byStart = readIn.get(graph) ?? new Map<number, Set<string>>()
    readIn.set(graph, byStart.set(definition.start, new Set([...(byStart.get(definition.start) ?? []), ...segments])))
  }

  return [...readIn].flatMap(([graph, byStart]) => {
    const certain = [...byStart].filter(([, segments]) => !canReturnPast(graph, segments))
    return certain.map(([start]) => ({ from: functionKey(path, graph.root.start), to: bindingKey(path, start) }))
  })
}
