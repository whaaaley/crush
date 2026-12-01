import { locate, type Node, type Parsed, walk } from '../../utils/ast.ts'
import { declaredFunctionsOf, entriesOf } from './entries.ts'
import type { Paths } from './paths.ts'

const functionTypes: ReadonlySet<string> = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

// Each top-level function and the name it goes by, a declaration's own or the `const` it is written to, exported or not, and each method of a top-level class as `Class.method`.
const topLevelFunctionsIn = (body: Node[]): { name: string; node: Node }[] => {
  return body.flatMap((item) => {
    const declaration = item.type === 'ExportNamedDeclaration' || item.type === 'ExportDefaultDeclaration' ? item.declaration : item
    if (!declaration) return []
    if (declaration.type === 'ClassDeclaration' && declaration.id) {
      const owner = declaration.id.name
      return declaration.body.body.flatMap((member) => (member.type === 'MethodDefinition' && member.key.type === 'Identifier' && functionTypes.has(member.value.type) ? [{ name: `${owner}.${member.key.name}`, node: member.value }] : []))
    }

    return declaredFunctionsOf(declaration)
  })
}

// Entry handlers join the file's named functions in source order.
export const namedFunctionsIn = (source: string, parsed: Parsed, paths: Paths): { name: string; node: Node }[] => {
  const at = locate(source)
  const keyOf = (node: Node): string => {
    const { line, column } = at(node.start)
    return `L${line}C${column}`
  }
  const listed = topLevelFunctionsIn(parsed.program.body)
  const byKey = new Map<string, Node>()
  walk(parsed.program, ({ node }) => {
    if (functionTypes.has(node.type)) byKey.set(keyOf(node), node)
  })
  const starts = new Set(listed.map(({ node }) => node.start))
  for (const entry of entriesOf(source, parsed, paths)) {
    const node = byKey.get(entry.key)
    if (!node || starts.has(node.start)) continue
    const name = entry.kind === 'procedure' || entry.kind === 'tool' ? `${entry.kind}:${entry.name}` : entry.name
    listed.push({ name, node })
    starts.add(node.start)
  }
  const names = new Set<string>()
  return listed
    .toSorted((a, b) => a.node.start - b.node.start)
    .map(({ name, node }) => {
      const unique = names.has(name) ? `${name} (${keyOf(node)})` : name
      names.add(unique)
      return { name: unique, node }
    })
}
