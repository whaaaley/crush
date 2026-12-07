import { locate, type Node, type Parsed } from '../../utils/ast.ts'
import { entryAt } from '../../utils/lookup.ts'
import type { Reference } from '../cfg/paths.ts'
import type { Listener } from '../walk/walk.ts'
import { bindingKey, exportKey, fileKey, functionKey } from './keys.ts'

// Each node of the graph, at the level the code works at, with what it says about the code beside it.
// An export names the binding it passes on, a binding the function or file it sits in, and both are read by what the questions ask.
// An export a star passes on is not the file's own, and a binding holding a regular expression is a pattern.
// A binding also names the imports only it reads, which go with it if it goes.
type NodeBase = { key: string; file: string; name: string; line: number }
export type SymbolFileNode = NodeBase & { kind: 'file'; parsed: boolean }
// An export's bindings are every declaration under its name, more than one where TypeScript merges them, as a class and a namespace.
export type SymbolExportNode = NodeBase & { kind: 'export'; bindings: string[]; isOwn: boolean }
export type SymbolBindingNode = NodeBase & { kind: 'binding'; owner: string; isPattern: boolean; alongside: string[] }
export type SymbolFunctionNode = NodeBase & { kind: 'function'; owner: string }
// A file's namespace stands for every export it has, its own and those its stars pass on.
export type SymbolNamespaceNode = NodeBase & { kind: 'namespace' }
export type SymbolNode = SymbolFileNode | SymbolExportNode | SymbolBindingNode | SymbolFunctionNode | SymbolNamespaceNode

// Where an edge leads: a node of the file itself, or a file or export another module names, resolved once every file is read.
export type ImportTarget = { specifier: string; name: string | null } | { specifier: string; namespace: true }
export type Target = { key: string } | ImportTarget

// One file's part of the graph, from its text and scopes alone, its imports left open, so a file whose text holds keeps it between plans.
// It also names the modules whose every export it passes on, and the globs an `import.meta.glob` loads, by the code that loads them.
export type FileSymbols = {
  path: string
  nodes: SymbolNode[]
  edges: { from: string; to: Target }[]
  stars: string[]
  globs: { from: string; patterns: string[] }[]
}

// A file as the plan step read it, with the scopes its walk found, or none when it did not parse.
export type FileSymbolsInput = { path: string; source: string; scan: { parsed: Parsed; references: Reference[]; definitions: Map<string, Node>; parameters: Set<string>; unresolved: Node[]; walked: Walked } | null }

const functionTypes: ReadonlySet<string> = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

const bindingTypes: ReadonlySet<string> = new Set(['FunctionDeclaration', 'ClassDeclaration', 'TSEnumDeclaration', 'TSModuleDeclaration', 'VariableDeclarator'])

// A pattern slot holds a node or nothing.
const isNode = (value: unknown): value is Node => Boolean(value)

// The names a declaration binds, in source order: its own name, or every name a declarator's pattern holds at any depth, walked on a stack of its own.
// An ambient module's string name binds nothing a read can spell.
const namesOf = (node: Node): string[] => {
  const names: string[] = []
  const pending: Node[] = 'id' in node && node.id ? [node.id] : []
  for (let next = pending.pop(); next; next = pending.pop()) {
    const inner: (Node | null)[] = []
    if (next.type === 'Identifier') names.push(next.name)
    if (next.type === 'ArrayPattern') inner.push(...next.elements)
    if (next.type === 'ObjectPattern') inner.push(...next.properties.map((property) => (property.type === 'RestElement' ? property.argument : property.value)))
    if (next.type === 'RestElement') inner.push(next.argument)
    if (next.type === 'AssignmentPattern') inner.push(next.left)
    // A dotted namespace, as `A.B`, is read by its leftmost name.
    if (next.type === 'TSQualifiedName') inner.push(next.left)
    pending.push(...inner.filter(isNode).toReversed())
  }

  return names
}

// The name an import or export specifier spells, a plain name or a quoted string.
const nameOf = (node: Node): string => (node.type === 'Identifier' ? node.name : node.type === 'Literal' ? String(node.value) : '')

// The text a specifier spells, as a string literal or a template literal with nothing substituted, or none for one computed at run time.
export const fixedTextOf = (node: Node | null | undefined): string | null => {
  if (!node) return null
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value
  // Only a tagged template keeps an escape it cannot cook, so a plain one always has its cooked text.
  return node.type === 'TemplateLiteral' && !node.expressions.length ? node.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw).join('') : null
}

// Whether a node is `import.meta`, or a member of it such as `import.meta.url`.
const isImportMeta = (node: Node, property: string | null): boolean => {
  if (!property) return node.type === 'MetaProperty' && node.meta.name === 'import'
  return node.type === 'MemberExpression' && !node.computed && node.property.name === property && isImportMeta(node.object, null)
}

// Whether a declarator's value is a regular expression, a literal or a `new RegExp`.
const holdsPattern = (init: Node | null): boolean => {
  if (!init) return false
  if (init.type === 'Literal') return 'regex' in init
  return init.type === 'NewExpression' && init.callee.type === 'Identifier' && init.callee.name === 'RegExp'
}

// The tree of one file with every node's parent and the function or module whose run reaches it.
// The walk also lists, in its order, the nodes later passes read by kind, so none walks the whole file again.
export type Walked = { parents: Map<Node, Node>; owners: Map<Node, string>; declarations: Node[]; functions: Node[]; reads: Node[] }

// The kinds of node a file's reads in types, loads and globs come from.
const readTypes: ReadonlySet<string> = new Set(['TSTypeQuery', 'TSTypeReference', 'TSImportType', 'ImportExpression', 'NewExpression', 'CallExpression'])

// A walk of the file tells this each node before its children, in order, so a node's parent and its owner are known when it is entered.
// A declaration marked `declare`, or inside one, only describes a value made elsewhere, so it is no declaration a pass reads.
export const fileWalkOf = (path: string): { walked: Walked; listener: Listener } => {
  const walked: Walked = { parents: new Map(), owners: new Map(), declarations: [], functions: [], reads: [] }
  const ambient = new Set<Node>()
  // The root is its own parent, and runs with the module.
  const ownerOf = (node: Node, parent: Node): string => {
    if (node === parent) return fileKey(path)
    return functionTypes.has(parent.type) ? functionKey(path, parent.start) : entryAt(walked.owners, parent, 'the owner of a walked node')
  }
  const enter = (node: Node, parent: Node): void => {
    if (node !== parent) walked.parents.set(node, parent)
    walked.owners.set(node, ownerOf(node, parent))
    if (('declare' in node && node.declare === true) || ambient.has(parent)) ambient.add(node)
    if (bindingTypes.has(node.type) && !ambient.has(node)) walked.declarations.push(node)
    if (functionTypes.has(node.type)) walked.functions.push(node)
    if (readTypes.has(node.type)) walked.reads.push(node)
  }

  return { walked, listener: { enter, exit: (): void => {} } }
}

const disposingKinds: ReadonlySet<string> = new Set(['using', 'await using'])

// The binding key of every named declaration, leaving out a loop head's item, which the loop needs declared even when its body never reads it, and a `using` binding, which its scope disposes on exit.
const bindingsOf = (path: string, { parents, declarations }: Walked): Pick<FileTree, 'bindings' | 'names'> => {
  const bindings = new Map<Node, string>()
  const names = new Map<Node, string[]>()
  for (const node of declarations) {
    const bound = namesOf(node)
    if (!bound.length) continue
    const declaration = entryAt(parents, node, 'the parent of a declaration')
    if (declaration.type === 'VariableDeclaration' && disposingKinds.has(declaration.kind)) continue
    const head = parents.get(declaration)
    if (head?.type === 'ForInStatement' || head?.type === 'ForOfStatement') continue
    bindings.set(node, bindingKey(path, node.start))
    names.set(node, bound)
  }

  return { bindings, names }
}

// One parsed file as both stages read it: its tree's parents and owners, its bindings, and the node each read names, worked out once.
// Each binding's names are kept with it, since a declarator's pattern is read again for its node, its exports and its typeof names.
export type FileTree = Walked & { program: Parsed['program']; references: Reference[]; bindings: Map<Node, string>; names: Map<Node, string[]>; definitionOf: Map<Node, Node | undefined>; unresolved: Node[] }

// The node each read names, a declarator whose own name writes the variable first, since eslint-scope can define a variable first as a parameter when a destructured parameter's type names it, as in `{ path: string }`.
// A parameter names none, since eslint-scope defines it by the function taking it, which would read as the function's own binding.
type DefinitionsInput = { references: Reference[]; definitions: Map<string, Node>; parameters: Set<string>; parents: Map<Node, Node> }

const definitionsOf = ({ references, definitions, parameters, parents }: DefinitionsInput): Map<Node, Node | undefined> => {
  const declaredBy = new Map<string, Node>()
  for (const { identifier, variable } of references) {
    const parent = entryAt(parents, identifier, 'the parent of a read')
    if ('id' in parent && parent.id === identifier) declaredBy.set(variable, parent)
  }

  const definitionOf = (variable: string): Node | undefined => declaredBy.get(variable) ?? (parameters.has(variable) ? undefined : definitions.get(variable))
  return new Map(references.map(({ identifier, variable }) => [identifier, definitionOf(variable)]))
}

export const fileTreeOf = (path: string, { parsed, references, definitions, parameters, unresolved, walked }: NonNullable<FileSymbolsInput['scan']>): FileTree => {
  const { bindings, names } = bindingsOf(path, walked)
  const definitionOf = definitionsOf({ references, definitions, parameters, parents: walked.parents })
  return { ...walked, program: parsed.program, references, bindings, names, definitionOf, unresolved }
}

// One file's nodes and edges: its loads, its reads of bindings and imports, `typeof` reads included, and what it exports.
// Any read of a function, a call or a hand-off alike, reaches it, so a function passed to another is reached wherever the code passing it runs.
// A function bound to no name, as a callback written inline, runs with the code holding it.
export const fileSymbolsOf = (path: string, source: string, tree: FileTree | null): FileSymbols => {
  const at = locate(source)
  const lineOf = (offset: number): number => at(offset).line
  const fileNode: SymbolFileNode = { key: fileKey(path), file: path, kind: 'file', name: path, line: 1, parsed: tree !== null }
  const symbols: FileSymbols = { path, nodes: [fileNode], edges: [], stars: [], globs: [] }
  if (!tree) return symbols

  const edge = (from: string, to: Target): void => {
    if ('key' in to && to.key === from) return
    symbols.edges.push({ from, to })
  }
  // TypeScript merges declarations of one name, as a class and a namespace, so each name has one export node leading to every binding declared under it.
  const exports = new Map<string, SymbolExportNode>()
  const exportOf = (name: string, line: number): SymbolExportNode => {
    const kept = exports.get(name)
    if (kept) return kept
    const made: SymbolExportNode = { key: exportKey(path, name), file: path, kind: 'export', name, line, bindings: [], isOwn: true }
    exports.set(name, made)
    symbols.nodes.push(made)
    return made
  }

  const { program, references, parents, owners, bindings, names, definitionOf, unresolved } = tree
  const namesAt = (node: Node): string[] => names.get(node) ?? []
  const ownerOf = (node: Node): string => entryAt(owners, node, 'the owner of a graph node')

  // Every named declaration is a binding, a function's binding leading to the function it holds.
  const bindingNodes = new Map<Node, SymbolBindingNode>()
  for (const [node, key] of bindings) {
    const held = node.type === 'VariableDeclarator' ? node.init : node
    const made: SymbolBindingNode = { key, file: path, kind: 'binding', name: namesAt(node).join(', '), line: lineOf(node.start), owner: ownerOf(node), isPattern: holdsPattern(held), alongside: [] }
    bindingNodes.set(node, made)
    symbols.nodes.push(made)
    if (held && functionTypes.has(held.type)) edge(key, { key: functionKey(path, held.start) })
  }

  // A namespace reaches every declaration in its body, as reading a namespace import reaches every export.
  for (const [node, key] of bindings) {
    for (let above = parents.get(node); above && !functionTypes.has(above.type); above = parents.get(above)) {
      const namespace = above.type === 'TSModuleDeclaration' ? bindings.get(above) : undefined
      if (!namespace) continue
      edge(namespace, { key })
      break
    }
  }

  for (const node of tree.functions) {
    const owner = ownerOf(node)
    const key = functionKey(path, node.start)
    symbols.nodes.push({ key, file: path, kind: 'function', name: '', line: lineOf(node.start), owner })
    const parent = parents.get(node)
    // A declaration with no name is only ever a default export, which the export reaches.
    const isBound = node.type === 'FunctionDeclaration' || (parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier')
    if (!isBound && parent?.type !== 'ExportDefaultDeclaration') edge(owner, { key })
  }

  // Each import specifier's module and the export it names.
  const imports = new Map<Node, ImportTarget>()
  for (const item of program.body) {
    if (item.type !== 'ImportDeclaration') continue
    for (const specifier of item.specifiers) {
      const from = item.source.value
      const name = specifier.type === 'ImportSpecifier' ? nameOf(specifier.imported) : 'default'
      imports.set(specifier, specifier.type === 'ImportNamespaceSpecifier' ? { specifier: from, namespace: true } : { specifier: from, name })
    }
  }

  // What reading a declaration reaches: its binding, or the export it imports, a namespace read for one static member reaching that export alone.
  const targetOf = (definition: Node | undefined, read: Node): Target | undefined => {
    if (!definition) return undefined
    const binding = bindings.get(definition)
    if (binding) return { key: binding }
    const imported = imports.get(definition)
    if (!imported || !('namespace' in imported)) return imported
    const parent = parents.get(read)
    if (parent?.type === 'MemberExpression' && parent.object === read && !parent.computed) return { specifier: imported.specifier, name: nameOf(parent.property) }
    if (parent?.type === 'TSQualifiedName' && parent.left === read) return { specifier: imported.specifier, name: nameOf(parent.right) }
    return imported
  }

  // Where each import is read, in code or in a type, so a removal can name the imports it leaves unread.
  const importReads = new Map<Node, number[]>()
  const noteRead = (definition: Node | undefined, offset: number): void => {
    if (definition && imports.has(definition)) importReads.set(definition, [...(importReads.get(definition) ?? []), offset])
  }
  // The binding whose value a read helps work out, in the same function: its initializer's, as `const L = live()` holds `live`, or an assignment's, as a `beforeEach` setting `x = live()`.
  const valueHolderOf = (identifier: Node): string | null => {
    for (let above = parents.get(identifier); above && !functionTypes.has(above.type); above = parents.get(above)) {
      const binding = bindings.get(above)
      if (binding) return binding
      if (above.type !== 'AssignmentExpression') continue
      const assigned = definitionOf.get(above.left)
      const target = assigned ? bindings.get(assigned) : undefined
      if (target) return target
    }

    return null
  }
  // Names the scopes leave out, a `typeof` in a type or a value read of a namespace, which the scopes declare no variable for, resolve against the module's own declarations and imports.
  const moduleNames = new Map<string, Node>()
  for (const item of program.body) {
    if (item.type === 'ImportDeclaration') for (const specifier of item.specifiers) moduleNames.set(specifier.local.name, specifier)
    const declaration = item.type === 'ExportNamedDeclaration' || item.type === 'ExportDefaultDeclaration' ? item.declaration : item
    if (!declaration) continue
    const declared = declaration.type === 'VariableDeclaration' ? declaration.declarations : [declaration]
    for (const node of declared) for (const name of namesAt(node)) moduleNames.set(name, node)
  }
  for (const { identifier, isRead } of references) {
    if (!isRead) continue
    const definition = definitionOf.get(identifier)
    noteRead(definition, identifier.start)
    const parent = parents.get(identifier)
    // Naming a binding in an export reaches it only through that export, and a declaration's own name, as a namespace merged with a class, reads nothing.
    if (parent?.type === 'ExportSpecifier' || parent?.type === 'ExportDefaultDeclaration') continue
    if (parent && 'id' in parent && parent.id === identifier) continue
    const target = targetOf(definition, identifier)
    if (!target) continue
    edge(ownerOf(identifier), target)
    // A module-level value is worked out by its initializer, so whatever reads the value reaches what the initializer read.
    const holder = valueHolderOf(identifier)
    if (holder) edge(holder, target)
  }

  // The scopes declare no variable for a namespace or an enum, so a read of one is unresolved, and it reaches the one its name spells in scope, as a read would.
  // A namespace's own name is reported too, which names it rather than reading it.
  // A namespace or enum may be declared in any block or switch case, so a read reaches the nearest one in scope, found in the statements of each around it.
  // Most files declare no namespace or enum, so a read of any other name, as of a built-in global, is settled without a walk.
  const scopedNames = new Set([...bindingNodes].filter(([node]) => node.type === 'TSEnumDeclaration' || node.type === 'TSModuleDeclaration').map(([, made]) => made.name))
  const scopedDeclarationOf = (identifier: Node): Node | undefined => {
    const name = nameOf(identifier)
    if (!scopedNames.has(name)) return undefined
    for (let above = parents.get(identifier); above; above = parents.get(above)) {
      const statements = above.type === 'SwitchCase' ? above.consequent : above.type === 'Program' || above.type === 'BlockStatement' || above.type === 'TSModuleBlock' ? above.body : []
      for (const statement of statements) {
        const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
        if (declaration && (declaration.type === 'TSEnumDeclaration' || declaration.type === 'TSModuleDeclaration') && namesAt(declaration).includes(name)) return declaration
      }
    }

    return undefined
  }
  for (const identifier of unresolved) {
    const parent = entryAt(parents, identifier, 'the parent of a read')
    if ('id' in parent && parent.id === identifier) continue
    const definition = scopedDeclarationOf(identifier)
    const target = targetOf(definition, identifier)
    if (!target) continue
    edge(ownerOf(identifier), target)
    const holder = valueHolderOf(identifier)
    if (holder) edge(holder, target)
  }

  const readByName = (identifier: Node): void => {
    const definition = moduleNames.get(nameOf(identifier))
    noteRead(definition, identifier.start)
    const target = targetOf(definition, identifier)
    if (target) edge(fileNode.key, target)
  }

  for (const node of tree.reads) {
    const owner = ownerOf(node)
    // A value read in a type is needed to compile, so the module reaches it.
    // A class or enum named as a type is read the same way, as an annotation or a qualified enum member.
    const typeName = node.type === 'TSTypeQuery' ? node.exprName : node.type === 'TSTypeReference' ? node.typeName : null
    const name = typeName?.type === 'TSQualifiedName' ? typeName.left : typeName
    if (name?.type === 'Identifier') readByName(name)

    // An import type names a module's export by its first name, as `import('./m').X.Y` names `X`, and naming none stands for the whole module, as a namespace does.
    if (node.type === 'TSImportType') {
      const specifier = fixedTextOf(node.source)
      let first = node.qualifier
      while (first?.type === 'TSQualifiedName') first = first.left
      if (specifier) {
        edge(fileNode.key, { specifier, name: null })
        edge(fileNode.key, first?.type === 'Identifier' ? { specifier, name: first.name } : { specifier, namespace: true })
      }
    }

    // A dynamic import of a fixed specifier loads its file and reaches every export, from the code that imports it.
    if (node.type === 'ImportExpression') {
      const specifier = fixedTextOf(node.source)
      if (!specifier) continue
      edge(owner, { specifier, name: null })
      edge(owner, { specifier, namespace: true })
    }

    // `new URL('./worker.ts', import.meta.url)` names a file a worker or a loader runs.
    if (node.type === 'NewExpression' && node.callee.type === 'Identifier' && node.callee.name === 'URL') {
      const [first, second] = node.arguments
      const specifier = fixedTextOf(first)
      if (!specifier || !second || !isImportMeta(second, 'url')) continue
      edge(owner, { specifier, name: null })
      edge(owner, { specifier, namespace: true })
    }

    if (node.type === 'CallExpression' && isImportMeta(node.callee, 'glob')) {
      const [first] = node.arguments
      const patterns = first?.type === 'ArrayExpression' ? first.elements.map((element) => fixedTextOf(element)) : [fixedTextOf(first)]
      symbols.globs.push({ from: owner, patterns: patterns.filter((pattern) => pattern !== null) })
    }
  }

  for (const item of program.body) {
    // A module or value imported for its type is needed to compile, so the importing module reaches it.
    if (item.type === 'ImportDeclaration') {
      edge(fileNode.key, { specifier: item.source.value, name: null })
      for (const specifier of item.specifiers) {
        const imported = imports.get(specifier)
        if (imported && (item.importKind === 'type' || (specifier.type === 'ImportSpecifier' && specifier.importKind === 'type'))) edge(fileNode.key, imported)
      }
    }

    if (item.type === 'ExportAllDeclaration') {
      edge(fileNode.key, { specifier: item.source.value, name: null })
      if (item.exported) edge(exportOf(nameOf(item.exported), lineOf(item.start)).key, { specifier: item.source.value, namespace: true })
      else symbols.stars.push(item.source.value)
    }

    if (item.type === 'ExportDefaultDeclaration') {
      const { declaration } = item
      const exported = exportOf('default', lineOf(item.start))
      const binding = bindings.get(declaration)
      if (binding) {
        edge(exported.key, { key: binding })
        exported.bindings.push(binding)
      }

      if (functionTypes.has(declaration.type) && !binding) edge(exported.key, { key: functionKey(path, declaration.start) })
      const target = targetOf(definitionOf.get(declaration), declaration)
      if (target) edge(exported.key, target)
      if (target && 'key' in target) exported.bindings.push(target.key)
    }

    if (item.type !== 'ExportNamedDeclaration' || item.exportKind === 'type') continue
    const { declaration, specifiers, source } = item
    if (source) edge(fileNode.key, { specifier: source.value, name: null })
    const declared = declaration?.type === 'VariableDeclaration' ? declaration.declarations : declaration ? [declaration] : []
    for (const node of declared) {
      const held = bindingNodes.get(node)
      if (!held) continue
      for (const name of namesAt(node)) {
        const exported = exportOf(name, lineOf(node.start))
        edge(exported.key, { key: held.key })
        exported.bindings.push(held.key)
      }
    }

    for (const specifier of specifiers) {
      if (specifier.exportKind === 'type') continue
      const exported = exportOf(nameOf(specifier.exported), lineOf(specifier.start))
      if (source) {
        edge(exported.key, { specifier: source.value, name: nameOf(specifier.local) })
        continue
      }

      const target = targetOf(definitionOf.get(specifier.local), specifier.local)
      if (!target) continue
      edge(exported.key, target)
      if ('key' in target) exported.bindings.push(target.key)
    }
  }

  // An import every read of which sits inside the declarations of one module-level name goes unread once that name is removed.
  // TypeScript merges declarations of one name, as a class and a namespace, so they hold an import together.
  // A binding standing at the top level, or exported there, is a class, function, enum or namespace, since a declarator's parent is its statement.
  // Those are the kinds TypeScript merges, so only they share a name, and any other binding, as one in a block, holds imports alone.
  const isMerged = (node: Node): boolean => {
    const parent = parents.get(node)
    return parent === program || (parent?.type === 'ExportNamedDeclaration' && parents.get(parent) === program)
  }
  const moduleBindings = [...bindingNodes].filter(([, made]) => made.owner === fileNode.key)
  const byName = [...Map.groupBy(moduleBindings, ([node, made]) => (isMerged(node) ? made.name : made.key)).values()]
  for (const [specifier, offsets] of importReads) {
    const holders = byName.find((group) => offsets.every((offset) => group.some(([node]) => offset >= node.start && offset < node.end)))
    if (!('local' in specifier)) continue
    const { local } = specifier
    for (const [, made] of holders ?? []) made.alongside.push(nameOf(local))
  }

  return symbols
}
