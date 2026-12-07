import { type Node, type Parsed, type Visit, visitorOf } from '../../utils/ast.ts'
import { type CrushError, failed } from '../../utils/errors.ts'
import { type Faults, noFaults } from '../../utils/faults.ts'
import type { Safe } from '../../utils/safe.ts'
import { type Listener, walkFile } from '../walk/walk.ts'
import { codePathWalker, type Graph } from './code-paths/analyzer.ts'
import { resolvedOf, scopeWalker, type Variable } from './scopes/scopes.ts'

export type { Graph, Segment } from './code-paths/analyzer.ts'

// One identifier's reference to a variable the file declares, as eslint-scope resolves it.
// `at` is where the access takes effect: a write lands once its value is worked out, so `i = i + 1` reads `i` before it writes it.
export type Reference = { identifier: Node; variable: string; definition: Node; isRead: boolean; isWrite: boolean; at: number }

// Each node's segments as the walk leaves it, which is where a decision on that node forks.
// A variable is escaping when a function other than its own writes it, so a call can change it between any two reads.
export type Paths = {
  graphs: Graph[]
  exits: Map<Node, string[]>
  references: Reference[]
  escaping: Set<string>
  definitions: Map<string, Node>
  constants: Set<string>
  parameters: Set<string>
  // The identifiers of runtime reads the scopes resolve to no variable, as a built-in global or a TypeScript namespace, which the scopes declare no variable for.
  unresolved: Node[]
}

type ScopeFacts = Omit<Paths, 'graphs' | 'exits'>

// The walk's runtime nodes, the root left out, are what crush's own walk visits.
export const visitListenerOf = (program: Node, onVisit: (visit: Visit) => void): Listener => {
  const visitor = visitorOf(program, onVisit)
  const isVisited = (node: Node, parent: Node, isRuntime: boolean): boolean => isRuntime && node !== parent
  return {
    enter: (node, parent, key, isRuntime): void => {
      if (isVisited(node, parent, isRuntime)) visitor.enter(node, parent, key)
    },
    exit: (node, parent, _key, isRuntime): void => {
      if (isVisited(node, parent, isRuntime)) visitor.exit()
    },
  }
}

// One walk drives the scopes and every listener a caller adds, as the code paths, a visitor or a graph's own collector.
const scopeFactsOf = (parsed: Parsed, faults: Faults, listeners: readonly Listener[]): ScopeFacts => {
  const scopes = scopeWalker(parsed.program)
  walkFile(parsed.program, faults, [scopes, ...listeners])

  const references: Reference[] = []
  const escaping = new Set<string>()
  // The node defining each variable, as its import specifier, its declarator or its function declaration, which a call graph resolves a callee by.
  const definitions = new Map<string, Node>()
  // The variables a `const` declares, which hold their first value for good.
  const constants = new Set<string>()
  const parameters = new Set<string>()
  const unresolved: Node[] = []

  // Two variables sharing a name in one file, as a `let x` in each of two blocks, are told apart by a count after the first.
  const ids = new Map<Variable, string>()
  const counts = new Map<string, number>()
  const idOf = (variable: Variable): string => {
    const kept = ids.get(variable)
    if (kept) return kept
    const count = (counts.get(variable.name) ?? 0) + 1
    counts.set(variable.name, count)
    const id = count === 1 ? variable.name : `${variable.name}:${count}`
    ids.set(variable, id)
    return id
  }

  for (const scope of scopes.scopes) {
    for (const reference of scope.references) {
      const resolved = resolvedOf(reference)
      const { identifier } = reference
      // A built-in global, as `Number` or `undefined`, resolves to no variable the file declares.
      // The walk also reaches types, where a key of `{ url: string }` names a variable it is not, which crush's runtime walk never visits.
      if (!reference.isRuntime) continue
      if (!resolved) {
        if (reference.isRead) unresolved.push(identifier)
        continue
      }

      const variable = idOf(resolved)
      const [definition] = resolved.defs
      definitions.set(variable, definition.node)
      if (definition.type === 'Parameter') parameters.add(variable)
      if (definition.kind === 'const') constants.add(variable)
      const at = reference.writeExpr ? reference.writeExpr.end : identifier.start
      references.push({ identifier, variable, definition: definition.node, isRead: reference.isRead, isWrite: reference.isWrite, at })
      if (reference.isWrite && reference.from.variableScope !== resolved.scope.variableScope) escaping.add(variable)
    }
  }

  return { references, escaping, definitions, constants, parameters, unresolved }
}

// The walk also tells each listener of every node, so a caller finds decisions, sites or a graph's nodes without walking the file again.
export const pathsOf = (parsed: Parsed, listeners: readonly Listener[] = []): Safe<Paths, CrushError> => {
  const paths = codePathWalker(parsed.program)
  const { graphs, exits, faults } = paths
  const facts = scopeFactsOf(parsed, faults, [paths, ...listeners])
  if (faults.error) return failed(`${parsed.path}: ${faults.error.message}`)
  return { data: { graphs, exits, ...facts }, error: null }
}

// The project map keeps this for every file, so the facts it never reads are left out.
export const referencesOf = (parsed: Parsed, listeners: readonly Listener[] = []): Safe<Pick<Paths, 'references' | 'definitions' | 'parameters' | 'unresolved'>, CrushError> => {
  const faults = noFaults()
  const { references, definitions, parameters, unresolved } = scopeFactsOf(parsed, faults, listeners)
  if (faults.error) return failed(`${parsed.path}: ${faults.error.message}`)
  return { data: { references, definitions, parameters, unresolved }, error: null }
}
