import { parseSync } from 'oxc-parser'
import { safe } from '../../utils/safe.ts'

// Positions, raw text and Babel's own markers say how code was written, never what it is.
const layoutKeys: ReadonlySet<string> = new Set(['start', 'end', 'range', 'loc', 'raw', 'extra'])

const associative: ReadonlySet<string> = new Set(['&&', '||'])

// The operands of a chain of one associative operator, flattened, so `a && (b && c)` and `a && b && c` read alike, as Babel prints both the second way.
const operandsOf = (node: unknown, operator: string): unknown[] => {
  if (typeof node !== 'object' || node === null || !('type' in node) || node.type !== 'LogicalExpression' || !('operator' in node) || node.operator !== operator) return [node]
  return [...operandsOf('left' in node ? node.left : null, operator), ...operandsOf('right' in node ? node.right : null, operator)]
}

// A tree written as what it is: layout dropped, logical chains flattened and regex flags in one order.
const shapeOf = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(shapeOf)
  if (typeof value !== 'object' || value === null) return value
  const operator = 'operator' in value && typeof value.operator === 'string' ? value.operator : ''
  if ('type' in value && value.type === 'LogicalExpression' && associative.has(operator)) return { type: 'LogicalChain', operator, operands: operandsOf(value, operator).map(shapeOf) }
  const shaped: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    if (layoutKeys.has(key)) continue
    shaped[key] = key === 'flags' && typeof child === 'string' ? child.split('').toSorted().join('') : shapeOf(child)
  }

  return shaped
}

// The tree of a piece of code read as an expression, or failing that as statements, or null where it parses as neither.
const treeOf = (code: string): string | null => {
  for (const wrapped of [`(${code}\n)`, code]) {
    const { data: parsed, error } = safe(() => parseSync('code.ts', wrapped, { preserveParens: false, sourceType: 'module' }))
    if (!error && !parsed.errors.length) return JSON.stringify(shapeOf(parsed.program.body))
  }

  return null
}

// Whether two pieces of code are the same tree, so a difference only in how a printer wrote it never counts.
export const sameCode = (a: string, b: string): boolean => {
  const tree = treeOf(a)
  return tree !== null && tree === treeOf(b)
}
