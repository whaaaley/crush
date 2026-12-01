import { locate, type Node, type NodeOf, type Parsed, walk } from '../../utils/ast.ts'
import type { Paths } from './paths.ts'

// How code outside a file starts running it: an exported function, the module's default, a Worker's `fetch`, a method of an exported class, a tRPC procedure or an MCP tool.
export type EntryKind = 'export' | 'default' | 'fetch' | 'method' | 'procedure' | 'tool'

// One way into a file's code, by its name and where its function starts.
export type Entry = { kind: EntryKind; name: string; key: string }

const functionTypes: ReadonlySet<string> = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

// The builder calls that end a tRPC procedure, and the server calls that register an MCP tool.
const procedureEnds: ReadonlySet<string> = new Set(['query', 'mutation', 'subscription'])
const toolRegistrations: ReadonlySet<string> = new Set(['registerTool', 'tool'])

// Whether a call names one of the methods on an object, as `query` in `procedure.query(handler)`.
const callsOneOf = (call: NodeOf<'CallExpression'>, methods: ReadonlySet<string>): boolean => {
  const { callee } = call
  if (callee.type !== 'MemberExpression' || callee.computed) return false
  const { property } = callee
  return property.type === 'Identifier' && methods.has(property.name)
}

// The name a property's key spells out in the code, a plain name or a quoted string, and none for a computed key.
const staticKeyOf = (property: NodeOf<'Property'>): string | null => {
  const { computed, key } = property
  if (key.type === 'Literal') return typeof key.value === 'string' && !computed ? key.value : null
  return key.type === 'Identifier' && !computed ? key.name : null
}

// The functions a declaration names: its own, or each a `const` or `let` is given, where a default export may leave its function without a name.
export const declaredFunctionsOf = (declaration: Node): { name: string; node: Node }[] => {
  if (declaration.type === 'FunctionDeclaration') return declaration.id ? [{ name: declaration.id.name, node: declaration }] : []
  if (declaration.type !== 'VariableDeclaration') return []
  return declaration.declarations.flatMap(({ id, init }) => (id.type === 'Identifier' && init && functionTypes.has(init.type) ? [{ name: id.name, node: init }] : []))
}

// Every entry a file exports: its named functions, its default, the `fetch` of a default object, and each public method of an exported class.
export const entriesOf = (source: string, parsed: Parsed, paths: Paths): Entry[] => {
  const at = locate(source)
  const keyAt = (offset: number): string => {
    const { line, column } = at(offset)
    return `L${line}C${column}`
  }

  const references = new Map(paths.references.map((reference) => [reference.identifier, reference]))
  const rewrites = paths.references.filter(({ identifier, definition, isWrite }) => {
    const isInit = definition.type === 'VariableDeclarator' && identifier.start >= definition.id.start && identifier.end <= definition.id.end
    return isWrite && !isInit
  })
  const reassigned = new Set(rewrites.map(({ variable }) => variable))
  // A named local handler points at its function, while imported and unresolved names keep their own span.
  const handlerOf = (handler: Node): Node => {
    const seen = new Set<string>()
    let named = handler
    for (let reference = references.get(named); reference; reference = references.get(named)) {
      const { variable, definition } = reference
      if (seen.has(variable) || paths.parameters.has(variable) || reassigned.has(variable)) return handler
      if (definition.type === 'FunctionDeclaration') return definition
      if (definition.type !== 'VariableDeclarator') return handler
      const { init } = definition
      if (!init) return handler
      if (functionTypes.has(init.type)) return init
      if (!paths.constants.has(variable)) return handler
      seen.add(variable)
      named = init
    }

    return handler
  }

  const entries: Entry[] = []
  // A class's own methods, a constructor and a private member excepted, since only a public method is called from outside.
  const methodsOf = (node: Node): void => {
    if (node.type !== 'ClassDeclaration' && node.type !== 'ClassExpression') return
    for (const member of node.body.body) {
      if (member.type === 'MethodDefinition' && member.kind === 'method' && member.key.type === 'Identifier' && member.value.type !== 'TSEmptyBodyFunctionExpression') {
        entries.push({ kind: 'method', name: member.key.name, key: keyAt(member.value.start) })
      }
    }
  }

  for (const item of parsed.program.body) {
    if (item.type === 'ExportDefaultDeclaration') {
      const declaration = item.declaration
      if (functionTypes.has(declaration.type)) {
        entries.push({ kind: 'default', name: 'default', key: keyAt(declaration.start) })
      }
      methodsOf(declaration)
      if (declaration.type === 'ObjectExpression') {
        for (const property of declaration.properties) {
          if (property.type === 'Property' && staticKeyOf(property) === 'fetch') {
            entries.push({ kind: 'fetch', name: 'fetch', key: keyAt(handlerOf(property.value).start) })
          }
        }
      }
    }

    if (item.type !== 'ExportNamedDeclaration' || !item.declaration) continue
    const { declaration } = item
    methodsOf(declaration)
    for (const { name, node } of declaredFunctionsOf(declaration)) {
      entries.push({ kind: 'export', name, key: keyAt(node.start) })
    }
  }

  // A router's property ending in a procedure's builder is a procedure by its key, and a tool's registration a tool by its name, each keyed where its handler starts.
  walk(parsed.program, ({ node }) => {
    if (node.type === 'Property' && node.value.type === 'CallExpression' && callsOneOf(node.value, procedureEnds)) {
      const name = staticKeyOf(node)
      const [handler] = node.value.arguments.toReversed()
      if (name && handler && (functionTypes.has(handler.type) || handler.type === 'Identifier')) {
        entries.push({ kind: 'procedure', name, key: keyAt(handlerOf(handler).start) })
      }
    }

    if (node.type !== 'CallExpression' || !callsOneOf(node, toolRegistrations)) return
    const [name] = node.arguments
    if (name?.type !== 'Literal' || typeof name.value !== 'string') return
    const handler = node.arguments.reduce<Node>((_, argument) => argument, name)
    if (functionTypes.has(handler.type) || handler.type === 'Identifier') {
      entries.push({ kind: 'tool', name: name.value, key: keyAt(handlerOf(handler).start) })
    }
  })
  return entries
}
