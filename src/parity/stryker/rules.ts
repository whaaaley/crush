import { posix } from 'node:path'
import { type Node, visitorKeys } from 'oxc-parser'
import type { Context } from '../../mutators/mutator.ts'
import type { NodeOf } from '../../utils/ast.ts'

// The rules behind the intended differences, stated here on their own rather than imported from the crush code they describe.
// An import would carry a bug planted in that code into its own excuse, so the check would report nothing.

const forkTypes: ReadonlySet<string> = new Set(['IfStatement', 'ConditionalExpression', 'WhileStatement', 'DoWhileStatement', 'ForStatement'])

// Whether a node sits inside the test of an if, ternary, while, do-while or for.
export const inForkTest = ({ ancestors, node }: Context): boolean => {
  const path = [...ancestors, node]
  return path.some((above, index) => forkTypes.has(above.type) && index + 1 < path.length && 'test' in above && above.test === path[index + 1])
}

const perItemMethods: ReadonlySet<string> = new Set(['filter', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex'])

// Whether a callback is handed to a per-item method named plainly, as `xs.filter(f)`, whose answer decides per item.
export const decidesPerItem = (parent: Node): boolean => {
  if (parent.type !== 'CallExpression' || parent.callee.type !== 'MemberExpression' || parent.callee.computed) return false
  const { property } = parent.callee
  return property.type === 'Identifier' && perItemMethods.has(property.name)
}

// Matches an error class's name, as `Error` or `RangeError`.
export const errorClassPattern = /Error$/

// Whether a node builds an error: a throw, or a plain-named error class called or constructed.
const buildsError = (node: Node): boolean => node.type === 'ThrowStatement' || ((node.type === 'NewExpression' || node.type === 'CallExpression') && node.callee.type === 'Identifier' && errorClassPattern.test(node.callee.name))

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'

// Every identifier named `name` under a node, beside whether some node above it, within that subtree, builds an error.
const readsOf = (root: Node, name: string): boolean[] => {
  const found: boolean[] = []
  const visit = (node: Node, isInError: boolean): void => {
    const inError = isInError || buildsError(node)
    if (node.type === 'Identifier' && node.name === name) found.push(inError)
    for (const key of visitorKeys[node.type] ?? []) {
      const held: unknown = Reflect.get(node, key)
      for (const child of [held].flat()) {
        if (isNode(child)) visit(child, inError)
      }
    }
  }

  visit(root, false)
  return found
}

type Callable = NodeOf<'ArrowFunctionExpression' | 'FunctionExpression' | 'FunctionDeclaration'>

const isCallable = (node: Node | null | undefined): node is Callable => node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionExpression' || node?.type === 'FunctionDeclaration'

// The function a declaration names `name`, as `function name` or `const name = () => ...`.
const functionNamed = (node: Node, name: string): Callable | undefined => {
  if (node.type === 'FunctionDeclaration') return node.id?.name === name ? node : undefined
  if (node.type === 'VariableDeclaration') return node.declarations.map((declarator) => functionNamed(declarator, name)).find(Boolean)
  if (node.type !== 'VariableDeclarator' || node.id.type !== 'Identifier' || node.id.name !== name) return undefined
  return isCallable(node.init) ? node.init : undefined
}

const exportedName = (node: Node): string => (node.type === 'Identifier' ? node.name : node.type === 'Literal' ? String(node.value) : '')

// The project file a relative specifier names from a file, or null for a package.
const targetOf = (from: string, specifier: string): string | null => (specifier.startsWith('./') || specifier.startsWith('../') ? posix.join(posix.dirname(from), specifier) : null)

type ExportInput = { project: Context['project']; path: string; name: string; seen: ReadonlySet<string> }

// The function a project file exports as `name`, declared there, re-exported from a local, or re-exported from another file, each file read once.
const exportedFunction = ({ project, path, name, seen }: ExportInput): Callable | undefined => {
  const program = project.get(path)
  if (!program || seen.has(path)) return undefined
  const next = new Set([...seen, path])
  for (const item of program.body) {
    if (item.type !== 'ExportNamedDeclaration') continue
    const declared = item.declaration ? functionNamed(item.declaration, name) : undefined
    if (declared) return declared
    const specifier = item.specifiers.find((each) => exportedName(each.exported) === name)
    if (!specifier) continue
    const local = exportedName(specifier.local)
    if (item.source) {
      const target = targetOf(path, item.source.value)
      return target === null ? undefined : exportedFunction({ project, path: target, name: local, seen: next })
    }

    return program.body.map((each) => functionNamed(each, local)).find(Boolean) ?? importedFunction({ project, path, local, seen: next })
  }

  return undefined
}

type ImportInput = { project: Context['project']; path: string; local: string; seen: ReadonlySet<string> }

// The function a file's named import of `local` binds, read from the file it imports.
const importedFunction = ({ project, path, local, seen }: ImportInput): Callable | undefined => {
  const program = project.get(path)
  for (const item of program ? program.body : []) {
    if (item.type !== 'ImportDeclaration') continue
    const specifier = item.specifiers.find((each) => each.type === 'ImportSpecifier' && each.local.name === local)
    if (specifier?.type !== 'ImportSpecifier') continue
    const target = targetOf(path, item.source.value)
    return target === null ? undefined : exportedFunction({ project, path: target, name: exportedName(specifier.imported), seen })
  }

  return undefined
}

// The function a plain callee names: the one its binding declares, or the one a named import of it brings in.
const calleeFunction = ({ bindings, project, path }: Context, callee: NodeOf<'Identifier'>): Callable | undefined => {
  const definition = bindings.get(callee)
  if (!definition) return undefined
  if (definition.type === 'ImportSpecifier') return importedFunction({ project, path, local: callee.name, seen: new Set() })
  return functionNamed(definition, callee.name)
}

// Whether a string is only a person's to read: inside an error being built, or handed to a parameter its named function reads, and reads only to build an error.
export const isDiagnostic = (context: Context): boolean => {
  const { node, parent, key, ancestors } = context
  if (ancestors.some(buildsError)) return true
  if (parent.type !== 'CallExpression' || key !== 'arguments' || parent.callee.type !== 'Identifier') return false
  const fn = calleeFunction(context, parent.callee)
  const param = fn?.params[parent.arguments.findIndex((argument) => argument === node)]
  if (!fn || param?.type !== 'Identifier') return false
  const reads = readsOf(fn.body ?? fn, param.name)
  return reads.length > 0 && reads.every(Boolean)
}
