import type { Mutation, Project } from '../mutators/mutator.ts'
import { groupedOf, replace } from '../mutators/mutator.ts'
import { parseSync } from 'oxc-parser'
import { locate, type Node, type NodeOf, type Parsed, type Visit, walk } from '../utils/ast.ts'
import { type CrushError, failed } from '../utils/errors.ts'
import type { Safe } from '../utils/safe.ts'
import type { ForkPlugin } from './forks.schema.ts'

// The project file a specifier names from a file, or null for a package, as the reachability resolver answers.
type Resolve = (from: string, specifier: string) => string | null

// What planning hands the plugins: the project's declared plugins and the resolver its imports follow.
export type Forks = { plugins: readonly ForkPlugin[]; resolve: Resolve }

// Matches a removal's placeholder: an argument by its position, or a method call's receiver.
export const placeholderPattern = /(?<![\w$])\$(?:this\b|\d+)/g

// Matches an `await` in a removal's text.
export const awaitPattern = /\bawait\b/

// Matches a read of `arguments` in a removal's text.
export const argumentsPattern = /\barguments\b/

type RemovalInput = { removal: string; receiver: string | null; args: readonly string[] }

// A removal's text in place of one call, each argument evaluated exactly once and in its written order: placed where the removal names it when it names each once, in order, after every one it leaves out, which run first; otherwise bound to a temporary.
// Every argument and the whole removal sit in parentheses, so no operator in the removal binds across them.
export const removalOf = ({ removal, receiver, args }: RemovalInput): Safe<string, CrushError> => {
  const given = [...(receiver === null ? [] : [{ name: '$this', text: receiver }]), ...args.map((text, index) => ({ name: `$${index}`, text }))]
  const used = [...removal.matchAll(placeholderPattern)].map(([name]) => name)
  for (const name of used) {
    if (name === '$this' && receiver === null) return failed('names $this, but the call has no receiver')
    if (!given.some((each) => each.name === name)) return failed(`names ${name}, but the call passes ${args.length} argument${args.length === 1 ? '' : 's'}`)
  }

  const tail = given.slice(given.length - used.length).map(({ name }) => name)
  const isInPlace = used.every((name, index) => name === tail[index])
  if (isInPlace) {
    const placed = removal.replace(placeholderPattern, (name) => `(${given.find((each) => each.name === name)?.text ?? ''})`)
    const unused = given.filter(({ name }) => !used.includes(name)).map(({ text }) => `(${text}), `)
    return { data: `(${unused.join('')}${placed})`, error: null }
  }

  const temporaryOf = (name: string): string => (name === '$this' ? '__this' : `__a${name.slice(1)}`)
  const body = removal.replace(placeholderPattern, (name) => `(${temporaryOf(name)})`)
  const parameters = given.map(({ name }) => temporaryOf(name)).join(', ')
  const values = given.map(({ text }) => text).join(', ')
  // A removal that awaits needs an async temporary, whose promise the call then awaits.
  if (awaitPattern.test(removal)) return { data: `(await (async (${parameters}) => (${body}))(${values}))`, error: null }
  return { data: `((${parameters}) => (${body}))(${values})`, error: null }
}

// A plugin's export as one call reaches it: the module it is imported from, resolved to a project file or kept as the package's specifier, and the name it is exported under there.
type Origin = { module: string; name: string }

type Program = Parsed['program']

const nameOf = (node: { type: 'Identifier'; name: string } | { type: 'Literal'; value: string }): string => (node.type === 'Identifier' ? node.name : node.value)

type OriginsInput = { project: Project; resolve: Resolve; path: string; definition: Node; program: Program }

// Every module and name an imported binding reaches, following a module that passes the export on, each file asked once.
const originsOf = ({ project, resolve, path, definition, program }: OriginsInput): Origin[] => {
  const declaration = program.body.find((item) => item.type === 'ImportDeclaration' && item.specifiers.some((specifier) => specifier === definition))
  if (declaration?.type !== 'ImportDeclaration' || definition.type !== 'ImportSpecifier') return []
  const origins: Origin[] = []
  const seen = new Set<string>()
  const follow = (from: string, specifier: string, name: string): void => {
    const module = resolve(from, specifier) ?? specifier
    if (seen.has(`${module}\0${name}`)) return
    seen.add(`${module}\0${name}`)
    origins.push({ module, name })
    for (const item of project.get(module)?.body ?? []) {
      if (item.type !== 'ExportNamedDeclaration' || !item.source) continue
      for (const each of item.specifiers) if (nameOf(each.exported) === name) follow(module, item.source.value, nameOf(each.local))
    }
  }

  follow(path, declaration.source.value, nameOf(definition.imported))
  return origins
}

type PluginSitesInput = { path: string; source: string; parsed: Parsed; project: Project; bindings: ReadonlyMap<Node, Node>; forks: Forks }

// How many syntax and semantic errors oxc finds in a file, the semantic ones catching an `await`, `yield` or `super` where its function cannot hold one.
const errorsIn = (source: string, path: string): number => parseSync(path, source, { sourceType: 'module', showSemanticErrors: true }).errors.length

// A plugin's site: the mutation that replaces the call, and the removal as the question shows it, each placeholder read as the code it names.
export type PluginSite = Mutation & { shown: string }

const functionTypes: ReadonlySet<string> = new Set(['FunctionDeclaration', 'FunctionExpression'])

// Each removal of each plugin a call inside a function reaches, when the call passes the plugin's count of arguments, as a mutation site.
// A removal is parsed in place, in the whole file, so one that awaits, yields or reads `super` or `new.target` where the call's function cannot refuses the plugin naming the call.
export const pluginSitesOf = ({ path, source, parsed, project, bindings, forks }: PluginSitesInput): Safe<PluginSite[], CrushError> => {
  const { plugins, resolve } = forks
  if (!plugins.length) return { data: [], error: null }
  const at = locate(source)
  const text = (node: Node): string => source.slice(node.start, node.end)
  const sites: PluginSite[] = []
  // A removal is weighed against the errors the file already has, so only one it brings refuses the plugin.
  const ownErrors = errorsIn(source, path)
  // The plugins a call's callee reaches, with the receiver a method's removal names.
  const matchesOf = (call: NodeOf<'CallExpression'>): { plugin: ForkPlugin; receiver: string | null }[] => {
    const { callee } = call
    const named = callee.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier' && callee.property.type === 'Identifier' ? { binding: callee.object, method: callee.property.name } : null
    const binding = callee.type === 'Identifier' ? callee : named?.binding
    const definition = binding ? bindings.get(binding) : undefined
    if (!binding || !definition) return []
    const suffix = named ? `.${named.method}` : ''
    const origins = originsOf({ project, resolve, path, definition, program: parsed.program }).map(({ module, name }) => ({ module, name: `${name}${suffix}` }))
    const isOwn = (plugin: ForkPlugin): boolean => plugin.arity === call.arguments.length && origins.some(({ module, name }) => module === plugin.export.module && name === plugin.export.name)
    const receiver = named ? text(named.binding) : null
    return plugins.filter(isOwn).map((plugin) => ({ plugin, receiver }))
  }

  // One plugin's removals at one call, or the refusal naming the first that cannot stand there.
  const removalSitesOf = (visit: Visit, node: NodeOf<'CallExpression'>, { plugin, receiver }: { plugin: ForkPlugin; receiver: string | null }): Safe<PluginSite[], CrushError> => {
    const call = `${path}:${at(node.start).line} \`${text(node)}\``
    if (node.arguments.some(({ type }) => type === 'SpreadElement')) return failed(`fork plugin ${plugin.name} cannot place a spread argument at ${call}`)
    const found: PluginSite[] = []
    const args = node.arguments.map(text)
    // An arrow reads `arguments` from the function around it, so one with no other function around it reads none.
    const isInArrowsOnly = !visit.ancestors.some(({ type }) => functionTypes.has(type))
    for (const removal of plugin.removals) {
      const { data: rendered, error: refused } = removalOf({ removal, receiver, args })
      if (refused) return failed(`fork plugin ${plugin.name}'s removal \`${removal}\` ${refused.message} at ${call}`)
      const site = replace({ ...visit, source, comments: parsed.comments, path, project, bindings }, node, rendered)
      const applied = `${source.slice(0, site.start)}${site.replacement}${source.slice(site.end)}`
      if (errorsIn(applied, path) > ownErrors) return failed(`fork plugin ${plugin.name}'s removal \`${removal}\` does not parse where it is applied at ${call}`)
      if (argumentsPattern.test(removal) && isInArrowsOnly) return failed(`fork plugin ${plugin.name}'s removal \`${removal}\` reads arguments outside a function at ${call}`)
      const shown = removal.replace(placeholderPattern, (name) => groupedOf(name === '$this' ? (receiver ?? '') : text(node.arguments[Number(name.slice(1))] ?? node)))
      found.push({ ...site, shown })
    }

    return { data: found, error: null }
  }

  // The walk cannot return early, so it keeps the first refusal and collects nothing after it.
  const refusals: CrushError[] = []
  walk(parsed.program, (visit) => {
    const { node } = visit
    if (refusals.length || !visit.inFunction || node.type !== 'CallExpression') return
    for (const match of matchesOf(node)) {
      const { data: found, error } = removalSitesOf(visit, node, match)
      if (error) {
        refusals.push(error)
        return
      }

      sites.push(...found)
    }
  })
  const [refusal] = refusals
  if (refusal) return { data: null, error: refusal }
  return { data: sites, error: null }
}
