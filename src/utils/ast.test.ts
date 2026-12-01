import { visitorKeys } from 'oxc-parser'
import { describe, expect, it } from 'vite-plus/test'
import { itemAt, lineBreakPattern, locate, namesProperty, type Node, ofType, parse, type Parsed, tokenAt, visitorOf, walk } from './ast.ts'
import { parsedOf } from './ast.testing.ts'
import { valueAt } from './lookup.ts'

let parses = 0

const freshPath = (): string => `fresh-${parses++}.ts`

const visitsOf = (source: string): string[] => {
  const found: string[] = []
  walk(parsedOf(source, freshPath()).program, ({ node, parent, key, inFunction }) => {
    found.push(`${node.type}<${parent.type}.${key}${inFunction ? ' inside' : ''}`)
  })
  return found
}

describe('walks', () => {
  it('an ambient module is left unvisited', { meta: { steps: 21 } }, () => {
    expect(visitsOf("declare module 'foreign' { export const value: number }")).toEqual([])
  })

  it('a tree too deep for the call stack is walked whole', { meta: { steps: 300080, stepsReason: 'a recursive walk survives about 9,000 levels, so only a tree 10,000 deep proves the walk keeps its own stack' } }, () => {
    const depth = 10_000
    expect(visitsOf(`x = ${'1 + '.repeat(depth)}1`).length).toBe(2 * depth + 4)
  })
})

const seen = (found: string[]): ((visit: { node: Node; ancestors: readonly Node[] }) => void) => {
  return ({ node, ancestors }: { node: Node; ancestors: readonly Node[] }): void => {
    found.push(`${node.type} [${ancestors.map((ancestor) => ancestor.type).join(' ')}]`)
  }
}

const replayedOf = (source: string): { first: string[]; nested: string[]; third: string[] } => {
  const { program } = parsedOf(source, freshPath())
  const first: string[] = []
  walk(program, seen(first))
  const nested: string[] = []
  walk(program, ({ node }) => {
    if (node.type === 'IfStatement') walk(program, seen(nested))
  })
  const third: string[] = []
  walk(program, seen(third))
  return { first, nested, third }
}

const ifTypes = [
  'IfStatement [Program]',
  'Identifier [Program IfStatement]',
  'ExpressionStatement [Program IfStatement]',
  'CallExpression [Program IfStatement ExpressionStatement]',
  'Identifier [Program IfStatement ExpressionStatement CallExpression]',
]

describe('replays', () => {
  it('replays a program walked twice in the same order, and walks it afresh from inside its own replay', { meta: { steps: 233 } }, () => {
    expect(replayedOf('if (a) b()')).toEqual({ first: ifTypes, nested: ifTypes, third: ifTypes })
  })
})

const named = (name: string): Record<string, unknown> => ({ type: 'Identifier', start: 1, end: 2, name })

const identifierNameOf = (node: Record<string, unknown>): string => ofType(node as unknown as Node, 'Identifier').name

describe('narrowed', () => {
  it('gives a node of the type its caller names', { meta: { steps: 1 } }, () => {
    expect(identifierNameOf(named('a'))).toEqual('a')
  })

  it('refuses a node of another type, naming both', { meta: { steps: 1 } }, async () => {
    await expect(async () => identifierNameOf({ type: 'Literal', start: 0, end: 1, value: 1 })).rejects.toThrow('Literal where Identifier was expected')
  })
})

const propertyNamesOf = (source: string): string[] => {
  const found: string[] = []
  walk(parsedOf(source, freshPath()).program, ({ node, parent, key }) => {
    if (node.type === 'Identifier') found.push(`${node.name} ${namesProperty(parent, key)}`)
  })
  return found
}

describe('properties', () => {
  it('tells a property name from a computed key and from the object it is read off', { meta: { steps: 164 } }, () => {
    expect(propertyNamesOf('a.b; a[b]')).toEqual(['a false', 'b true', 'a false', 'b false'])
  })
})

describe('parseRefusals', () => {
  it('a source that does not parse is refused, naming its file', { meta: { steps: 1 } }, () => {
    const { error } = parse('(', 'a.ts')
    expect(error?.message).toBe('a.ts: Expected `)` but found `EOF`')
  })

  it('a file with no import or export is read as a module, so a top-level for await parses', { meta: { steps: 2 } }, () => {
    expect(parsedOf('for await (const a of b);', 'a.js').program.sourceType).toBe('module')
  })

  it('a module reads await as an operator, so an escaped name after it is no escaped keyword', { meta: { steps: 2 } }, () => {
    expect(parsedOf('for (await o\\u0066 [0];;);', 'a.js').program.body.length).toBe(1)
  })
})

const nodeLocated = (source: string, offsets: number[]): { line: number; column: number }[] => offsets.map(locate(source))

describe('locations', () => {
  it('gives [\n      { line: 1, column: 0 },\n      { line: 1, column: 1 }', { meta: { steps: 56 } }, () => {
    expect(nodeLocated('a\nbc\n\nd', [0, 1, 2, 4, 5, 6, 7])).toEqual([
      { line: 1, column: 0 },
      { line: 1, column: 1 },
      { line: 2, column: 0 },
      { line: 2, column: 2 },
      { line: 3, column: 0 },
      { line: 4, column: 0 },
      { line: 4, column: 1 },
    ])
  })

  it('starts a line after every line terminator, a carriage return and line feed counting once', { meta: { steps: 38 } }, () => {
    expect(nodeLocated('a\rb\r\nc\u2028d\u2029e', [2, 5, 7, 9])).toEqual([
      { line: 2, column: 0 },
      { line: 3, column: 0 },
      { line: 4, column: 0 },
      { line: 5, column: 0 },
    ])
  })
})

describe('walk replays', () => {
  const program = (): Parsed['program'] => parsedOf('const f = (a) => a?.b.c\n', 'a.ts').program

  it('hands a second walk of a program the very visits the first kept', { meta: { steps: 226 } }, () => {
    const parsed = program()
    const first: unknown[] = []
    const second: unknown[] = []
    walk(parsed, (visit) => first.push(visit))
    walk(parsed, (visit) => second.push(visit))
    expect([first.length > 0, first.every((visit, index) => visit === second[index])]).toEqual([true, true])
  })

  it('walks a program afresh and whole when asked during its own replay', { meta: { steps: 444 } }, () => {
    const parsed = program()
    let whole = 0
    walk(parsed, () => whole++)
    let inner = 0
    let isFirst = true
    walk(parsed, () => {
      if (isFirst) walk(parsed, () => inner++)
      isFirst = false
    })
    expect(inner).toBe(whole)
  })

  it('leaves each outer visit its ancestors when a walk of the program runs inside it', { meta: { steps: 2624, stepsReason: 'the inner walk runs once per outer visit, which is the nesting under test' } }, () => {
    const parsed = program()
    const depths: number[] = []
    walk(parsed, ({ ancestors }) => depths.push(ancestors.length))
    const after: number[] = []
    walk(parsed, ({ ancestors }) => {
      walk(parsed, () => {})
      after.push(ancestors.length)
    })
    expect(after).toEqual(depths)
  })

  it('walks a subtree from its root, which it never visits itself', { meta: { steps: 204 } }, () => {
    const parsed = program()
    const types: string[] = []
    walk(itemAt(parsed.body, 0), ({ node }) => types.push(node.type))
    expect(types[0]).toBe('VariableDeclarator')
  })
})

describe('visitorOf', () => {
  it('tells the visits inside a chain from those outside it, and those inside a function from those outside', { meta: { steps: 62 } }, () => {
    const { program } = parsedOf('const f = () => a?.b\nx\n', 'a.ts')
    const seen: string[] = []
    const { enter, exit } = visitorOf(program, ({ node, chain, inFunction }) => seen.push(`${node.type}${chain ? '+chain' : ''}${inFunction ? '+fn' : ''}`))
    const visit = (node: Node, parent: Node, key: string): void => {
      enter(node, parent, key)
      for (const slot of valueAt(visitorKeys, node.type)) {
        const held: unknown = Reflect.get(node, slot)
        for (const child of (Array.isArray(held) ? held : [held]).filter((each): each is Node => Boolean(each))) visit(child, node, slot)
      }
      exit()
    }
    for (const statement of program.body) visit(statement, program, 'body')
    expect(seen).toEqual(['VariableDeclaration', 'VariableDeclarator', 'Identifier', 'ArrowFunctionExpression', 'ChainExpression+fn', 'MemberExpression+chain+fn', 'Identifier+chain+fn', 'Identifier+fn', 'ExpressionStatement', 'Identifier'])
  })

  it('hands a node entered under the root the root as its one ancestor', { meta: { steps: 6 } }, () => {
    const { program } = parsedOf('a\n', 'a.ts')
    const seen: Node[][] = []
    const { enter } = visitorOf(program, ({ ancestors }) => seen.push([...ancestors]))
    enter(itemAt(program.body, 0), program, 'body')
    expect(seen).toEqual([[program]])
  })

  it('gives no chain to a node entered under a root that is no chain', { meta: { steps: 7 } }, () => {
    const statement = ofType(itemAt(parsedOf('a.b\n', 'a.ts').program.body, 0), 'ExpressionStatement')
    const chains: (Node | null)[] = []
    const { enter } = visitorOf(statement, ({ chain }) => chains.push(chain))
    enter(statement.expression, statement, 'expression')
    expect(chains).toEqual([null])
  })
})

describe('lineBreakPattern', () => {
  it('matches each line terminator, a carriage return and line feed as one', { meta: { steps: 0 } }, () => {
    expect('a\rb\r\nc\nd\u2028e\u2029f'.match(lineBreakPattern)).toEqual(['\r', '\r\n', '\n', '\u2028', '\u2029'])
  })
})

describe('tokenAt', () => {
  const tokenIn = (source: string, token: string): number => tokenAt({ source, comments: parsedOf(source, freshPath()).comments, token, from: 0, to: source.length })

  it('finds the first token no comment holds', { meta: { steps: 35 } }, () => {
    expect(tokenIn('a /* + */ // +\n + b', '+')).toBe(16)
  })

  it('refuses a span whose every token sits in a comment', { meta: { steps: 13 } }, () => {
    expect(() => tokenIn('a /* + */', '+')).toThrow('no + outside a comment between 0 and 9')
  })
})
