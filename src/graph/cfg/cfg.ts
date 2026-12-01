import { type Node, type Parsed, walk } from '../../utils/ast.ts'
import type { CrushError } from '../../utils/errors.ts'
import type { Safe } from '../../utils/safe.ts'
import { type Decision, decisionCollector, ownerAt } from '../../decisions/decisions.ts'
import type { Mutation, Project } from '../../mutators/mutator.ts'
import { partsAt } from '../../mutators/mutators.ts'
import type { Listener } from '../walk/walk.ts'
import { type Paths, pathsOf, visitListenerOf } from './paths.ts'

export type { Decision, DecisionKind, Sides } from '../../decisions/decisions.ts'
export type { Graph, Segment } from './paths.ts'

// One place a mutator changes code inside a function, with the mutator's name and the named functions holding it.
export type Site = Mutation & { mutator: string; owner: string }

export type Cfg = {
  decisions: Decision[]
  sites: Site[]
  paths: Paths
  // The node defining each identifier's variable, and the named functions holding an offset, which a plugin's sites are matched and owned by.
  bindings: Map<Node, Node>
  ownerOf: (start: number) => string
}

// The node defining the variable each identifier reads or writes, as an import specifier, a declarator or a function declaration.
// A parameter's definition is the function taking it, never a declaration of its own value, so a parameter binds nothing.
export const bindingsOf = ({ references, parameters }: Pick<Paths, 'references' | 'parameters'>): Map<Node, Node> => {
  const bound = references.filter(({ variable }) => !parameters.has(variable))
  return new Map(bound.map(({ identifier, definition }) => [identifier, definition]))
}

// The listeners a caller adds hear the same walk, as a graph collecting the file's nodes.
type CfgInput = { source: string; parsed: Parsed; project: Project; listeners?: readonly Listener[] }

// One walk of the file builds its code paths and scopes and finds its decisions, then a second finds its mutation sites with every identifier bound.
export const cfgOf = ({ source, parsed, project, listeners = [] }: CfgInput): Safe<Cfg, CrushError> => {
  const collector = decisionCollector(source, parsed.comments)
  const found: (Mutation & { mutator: string })[] = []
  const { data: paths, error } = pathsOf(parsed, [visitListenerOf(parsed.program, (visit) => collector.visit(visit)), ...listeners])
  if (error) return { data: null, error }
  const bindings = bindingsOf(paths)
  walk(parsed.program, (visit) => {
    if (!visit.inFunction) return
    const context = { ...visit, source, comments: parsed.comments, path: parsed.path, project, bindings }
    for (const { name, mutate } of partsAt(visit.node.type)) {
      for (const mutation of mutate(context)) found.push({ ...mutation, mutator: name })
    }
  })
  const { decisions, owners } = collector.finish(paths)
  const sites = found.map((site) => Object.assign(site, { owner: ownerAt(owners, site.start) }))
  return { data: { decisions, sites, paths, bindings, ownerOf: (start) => ownerAt(owners, start) }, error: null }
}
