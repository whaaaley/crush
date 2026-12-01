import { describe, expect, it } from 'vite-plus/test'
import { itemAt, type Parsed } from '../../utils/ast.ts'
import { parsedOf } from '../../utils/ast.testing.ts'
import { type Paths, pathsOf, referencesOf as scopeReferencesOf, visitListenerOf } from './paths.ts'
import { dataOf } from '../../utils/safe.testing.ts'

let parses = 0

const freshPath = (): string => `fresh-${parses++}.ts`

const pathsOfSource = (source: string): Paths => dataOf(pathsOf(parsedOf(source, freshPath())))

describe('referencesOf', () => {
  it('resolves the same runtime reads, writes, and definitions without building code paths', { meta: { steps: 7175 } }, () => {
    const source = "import { n } from './n'; type T = typeof n; let a = n; function f(a: T) { return () => ++a }; a = f(a)()"
    const parsed = parsedOf(source, freshPath())
    const { references, definitions, parameters, unresolved } = dataOf(pathsOf(parsed))
    expect(dataOf(scopeReferencesOf(parsed))).toEqual({ references, definitions, parameters, unresolved })
  })
})

// A tree holding a node oxc has no child keys for, which only a bug in crush could hand the walk.
const unknownTree = (): Parsed => {
  const parsed = parsedOf('a', freshPath())
  Reflect.set(itemAt(parsed.program.body, 0), 'type', 'Unknown')
  return parsed
}

describe('broken trees', () => {
  it('a node of no known type is returned as an error, from the paths and from the references alone', { meta: { steps: 379 } }, () => {
    const broken = unknownTree()
    expect([pathsOf(broken).error?.message, scopeReferencesOf(broken).error?.message]).toEqual([`${broken.path}: no child keys of a node`, `${broken.path}: no child keys of a node`])
  })
})

describe('deep trees', () => {
  it('walks an expression deeper than the call stack', { meta: { steps: 1530450, stepsReason: 'a recursive walk can survive several thousand levels, so only a tree 10,000 deep proves it keeps its own stack' } }, () => {
    const parsed = parsedOf(`${'!'.repeat(10_000)}a`, freshPath())
    expect(dataOf(pathsOf(parsed)).graphs.length).toBe(1)
  })
})

describe('pathsOf', () => {
  it('hands each visit the nodes above it alone, a sibling left before the next is entered', { meta: { steps: 827 } }, () => {
    const depths: [string, number][] = []
    const parsed = parsedOf('a; b', freshPath())
    dataOf(pathsOf(parsed, [visitListenerOf(parsed.program, ({ node, ancestors }) => depths.push([node.type, ancestors.length]))]))
    expect(depths).toEqual([
      ['ExpressionStatement', 1],
      ['Identifier', 2],
      ['ExpressionStatement', 1],
      ['Identifier', 2],
    ])
  })

  it('a type left between two nodes takes nothing from the nodes above the second', { meta: { steps: 1596 } }, () => {
    const depths: [string, number][] = []
    const parsed = parsedOf('const a = (b as T) + c', freshPath())
    dataOf(pathsOf(parsed, [visitListenerOf(parsed.program, ({ node, ancestors }) => depths.push([node.type, ancestors.length]))]))
    expect(depths.slice(-4)).toEqual([
      ['BinaryExpression', 3],
      ['TSAsExpression', 4],
      ['Identifier', 5],
      ['Identifier', 4],
    ])
  })

  it('places a write where its value ends and a read where its name starts', { meta: { steps: 1542 } }, () => {
    const { references } = pathsOfSource('let i = 0; i = i + 1')
    expect(references.map(({ isWrite, at }) => [isWrite, at])).toEqual([
      [true, 9],
      [true, 20],
      [false, 15],
    ])
  })
})

type Ending = { root: string; returned: number; thrown: number; final: number; unreachable: number; named: boolean }

const endingsOf = (source: string): Ending[] => {
  return pathsOfSource(source).graphs.map((graph) => ({
    root: graph.root.type,
    returned: graph.returned.length,
    thrown: graph.thrown.length,
    final: graph.final.length,
    unreachable: graph.segments.filter((segment) => !segment.reachable).length,
    named: [...graph.final, ...graph.returned, ...graph.thrown].every((id) => graph.segments.some((segment) => segment.id === id)),
  }))
}

describe('endings', () => {
  it("a function's graph names the segments that return, throw and end it", { meta: { steps: 1744 } }, () => {
    expect(endingsOf('function f(a) { if (a) return 1; throw e }')).toEqual([
      { root: 'FunctionDeclaration', returned: 1, thrown: 1, final: 2, unreachable: 2, named: true },
      { root: 'Program', returned: 1, thrown: 0, final: 1, unreachable: 0, named: true },
    ])
  })
})

const moduleNodesOf = (source: string): string[] => {
  const graph = pathsOfSource(source).graphs.find((each) => each.root.type === 'Program')
  return graph ? graph.segments.flatMap((segment) => segment.nodes.map((node) => node.type)) : []
}

describe('listed', () => {
  it('a node after an if is listed only where the paths join, not in the ended branch too', { meta: { steps: 1438 } }, () => {
    expect(moduleNodesOf('if (a) b(); c()')).toEqual(['Program', 'IfStatement', 'Identifier', 'ExpressionStatement', 'CallExpression', 'Identifier', 'ExpressionStatement', 'CallExpression', 'Identifier'])
  })
})

const referencesOf = (source: string): { references: string[]; escaping: string[] } => {
  const { references, escaping } = pathsOfSource(source)
  return {
    references: references.map((reference) => `${reference.variable} ${reference.isRead ? 'r' : ''}${reference.isWrite ? 'w' : ''}`),
    escaping: [...escaping],
  }
}

describe('referenced', () => {
  it('a variable written only in its own function stays put, while one a nested function writes escapes', { meta: { steps: 2926 } }, () => {
    expect(referencesOf('let a = 1; a++; let b = 0; const g = () => { b = 1 }')).toEqual({ references: ['a w', 'a rw', 'b w', 'g w', 'b w'], escaping: ['b'] })
  })

  it('a name no declaration binds is no reference', { meta: { steps: 650 } }, () => {
    expect(referencesOf('x = 1')).toEqual({ references: [], escaping: [] })
  })

  it('a built-in global is no variable of the file', { meta: { steps: 969 } }, () => {
    expect(referencesOf('let a = Number(1)')).toEqual({ references: ['a w'], escaping: [] })
  })

  it('a key of a type naming a variable is no reference of it', { meta: { steps: 2251 } }, () => {
    expect(referencesOf('let o; const { a }: { a: number } = o')).toEqual({ references: ['a w', 'o r'], escaping: [] })
  })

  it('a second variable of one name is told apart by its count', { meta: { steps: 3557 } }, () => {
    expect(referencesOf('const f = () => { { let a = 1; g(a) } { let a = 2; g(a) } }')).toEqual({ references: ['f w', 'a w', 'a r', 'a:2 w', 'a:2 r'], escaping: [] })
  })

  it('a variable a nested function only reads stays put', { meta: { steps: 1408 } }, () => {
    expect(referencesOf('let c = 0; const g = () => c')).toEqual({ references: ['c w', 'g w', 'c r'], escaping: [] })
  })

  it("a function's own `arguments` resolves to a variable the file never declares, so it is no reference", { meta: { steps: 910 } }, () => {
    expect(referencesOf('function f() { return arguments }')).toEqual({ references: [], escaping: [] })
  })
})

const graphNodesOf = (source: string): string[] => pathsOfSource(source).graphs.map((graph) => `${graph.root.type}: ${graph.segments.flatMap((segment) => segment.nodes.map((node) => node.type)).join(' ')}`)

describe('nested', () => {
  it('each function is listed in the path directly around it, however deep', { meta: { steps: 1141 } }, () => {
    expect(graphNodesOf('const f = () => () => () => 1')).toEqual([
      'ArrowFunctionExpression: ArrowFunctionExpression Literal',
      'ArrowFunctionExpression: ArrowFunctionExpression ArrowFunctionExpression',
      'ArrowFunctionExpression: ArrowFunctionExpression ArrowFunctionExpression',
      'Program: Program VariableDeclaration VariableDeclarator Identifier ArrowFunctionExpression',
    ])
  })
})

const loopsOf = (source: string): boolean => pathsOfSource(source).graphs.some((graph) => graph.segments.some((segment) => segment.loops.length > 0))

describe('loopless', () => {
  it('a graph with no loop records no loop', { meta: { steps: 955 } }, () => {
    expect(loopsOf('if (a) b()')).toEqual(false)
  })
})

const visitedOf = (source: string): string[] => {
  const types: string[] = []
  const parsed = parsedOf(source, freshPath())
  dataOf(pathsOf(parsed, [visitListenerOf(parsed.program, (visit) => types.push(visit.node.type))]))
  return types
}

describe('visited', () => {
  it('the walk hands on runtime nodes only, never the root or a type', { meta: { steps: 1123 } }, () => {
    expect(visitedOf('type T = string; f()')).toEqual(['ExpressionStatement', 'CallExpression', 'Identifier'])
  })
})
