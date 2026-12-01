import { itemAt, type Node, type NodeOf, walk } from '../utils/ast.ts'
import { type Context, type Mutator, inForkTest, on, type Project, replace, text } from './mutator.ts'

const declarationParents: ReadonlySet<string> = new Set([
  'ImportDeclaration',
  'ExportNamedDeclaration',
  'ExportAllDeclaration',
  'ImportSpecifier',
  'ExportSpecifier',
  'ImportAttribute',
  'ImportExpression',
  'JSXAttribute',
  'ExpressionStatement',
])
const namingCalls: ReadonlySet<string> = new Set(['require', 'Symbol'])
const strictEqualities: ReadonlySet<string> = new Set(['===', '!=='])

// Matches the name of an error class, as `Error` or `RangeError`.
export const errorNamePattern = /Error$/

// Whether a node builds an error: a throw, or a call or `new` of an error class.
const buildsError = (node: Node): boolean => node.type === 'ThrowStatement' || ((node.type === 'NewExpression' || node.type === 'CallExpression') && node.callee.type === 'Identifier' && errorNamePattern.test(node.callee.name))

type Callable = NodeOf<'ArrowFunctionExpression' | 'FunctionExpression' | 'FunctionDeclaration'>

// Whether a parameter is read, and read only to build an error, so what it is handed is only a message.
const readsOnlyInErrors = (fn: Callable, name: string): boolean => {
  let reads = 0
  let isElsewhere = false
  walk(fn.body ?? fn, ({ node, ancestors }) => {
    if (node.type !== 'Identifier' || node.name !== name) return
    reads++
    if (!ancestors.some(buildsError)) isElsewhere = true
  })
  return reads > 0 && !isElsewhere
}

// A relative specifier from a file, worked out to the project path it names, or null for any other specifier or one climbing past the project's root.
const resolvedOf = (from: string, specifier: string): string | null => {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return null
  const parts = from.split('/').slice(0, -1)
  for (const part of specifier.split('/')) {
    if (part === '..' && !parts.length) return null
    if (part === '..') parts.pop()
    else if (part !== '.') parts.push(part)
  }

  return parts.join('/')
}

const nameOf = (node: { type: 'Identifier'; name: string } | { type: 'Literal'; value: string }): string => (node.type === 'Identifier' ? node.name : node.value)

// The function a declaration gives a name, as `function x` or `const x = () => ...`.
const declaredIn = (declaration: Node, name: string): Callable | undefined => {
  if (declaration.type === 'FunctionDeclaration') return declaration.id?.name === name ? declaration : undefined
  if (declaration.type === 'VariableDeclaration') return declaration.declarations.map((declarator) => declaredIn(declarator, name)).find(Boolean)
  if (declaration.type !== 'VariableDeclarator') return undefined
  const { id, init } = declaration
  return id.type === 'Identifier' && id.name === name && (init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression') ? init : undefined
}

// The function a file's top-level name binds: declared there, or imported from a file of the project.
const boundIn = (project: Project, path: string, name: string, seen: ReadonlySet<string>): Callable | undefined => {
  const program = project.get(path)
  if (!program) return undefined
  for (const item of program.body) {
    const declared = declaredIn(item.type === 'ExportNamedDeclaration' && item.declaration ? item.declaration : item, name)
    if (declared) return declared
    if (item.type !== 'ImportDeclaration') continue
    for (const specifier of item.specifiers) {
      if (specifier.type !== 'ImportSpecifier' || specifier.local.name !== name) continue
      const target = resolvedOf(path, item.source.value)
      return target === null ? undefined : exportedFrom(project, target, nameOf(specifier.imported), seen)
    }
  }

  return undefined
}

// The function a file of the project exports under a name, followed through re-exports, each file asked once so a cycle ends.
const exportedFrom = (project: Project, path: string, name: string, seen: ReadonlySet<string>): Callable | undefined => {
  const program = project.get(path)
  if (!program || seen.has(path)) return undefined
  const next = new Set([...seen, path])
  for (const item of program.body) {
    if (item.type !== 'ExportNamedDeclaration') continue
    if (item.declaration) {
      const declared = declaredIn(item.declaration, name)
      if (declared) return declared
    }
    for (const specifier of item.specifiers) {
      if (nameOf(specifier.exported) !== name) continue
      const local = nameOf(specifier.local)
      if (!item.source) return boundIn(project, path, local, next)
      const target = resolvedOf(path, item.source.value)
      return target === null ? undefined : exportedFrom(project, target, local, next)
    }
  }

  return undefined
}

// The function a callee names: the declaration in scope where it is called, or the export a named import of it binds.
const calledBy = ({ bindings, project, path, ancestors }: Context, callee: NodeOf<'Identifier'>): Callable | undefined => {
  const definition = bindings.get(callee)
  if (definition?.type !== 'ImportSpecifier') return definition && declaredIn(definition, callee.name)
  const program = itemAt(ancestors, 0)
  const declaration = program.type === 'Program' ? program.body.find((item) => item.type === 'ImportDeclaration' && item.specifiers.some((specifier) => specifier === definition)) : undefined
  const target = declaration?.type === 'ImportDeclaration' ? resolvedOf(path, declaration.source.value) : null
  return target === null ? undefined : exportedFrom(project, target, nameOf(definition.imported), new Set())
}

// A string only a person reads: one inside an error being built, or one handed to a parameter of a named function read only to build an error.
const isDiagnostic = (context: Context): boolean => {
  const { node, parent, key, ancestors } = context
  if (ancestors.some(buildsError)) return true
  if (parent.type !== 'CallExpression' || key !== 'arguments' || parent.callee.type !== 'Identifier') return false
  const fn = calledBy(context, parent.callee)
  if (!fn) return false
  const param = fn.params[parent.arguments.findIndex((argument) => argument === node)]
  return param?.type === 'Identifier' && readsOnlyInErrors(fn, param.name)
}

// A template empties and an empty one gains text, except a tagged one.
const template = on('TemplateLiteral', (node, context) => {
  if (context.key === 'quasi' || isDiagnostic(context)) return []
  return [replace(context, node, text(context.source, node) === '``' ? '`Stryker was here!`' : '``')]
})

// A string empties and an empty one gains text, except one naming a module, a key, a symbol or a statement of its own.
// A string compared strictly inside a fork test is left out, since forcing the test already tells the comparison apart.
const literal = on('Literal', (node, context) => {
  const { parent, key, source } = context
  if (typeof node.value !== 'string' || declarationParents.has(parent.type) || key === 'key') return []
  if (parent.type === 'CallExpression' && namingCalls.has(text(source, parent.callee))) return []
  if (parent.type === 'BinaryExpression' && strictEqualities.has(parent.operator) && inForkTest(context)) return []
  if (isDiagnostic(context)) return []
  return [replace(context, node, node.value ? '""' : '"Stryker was here!"')]
})

export const stringLiteral: Mutator = { name: 'StringLiteral', source: 'stryker', parts: [template, literal] }
