import { describe, expect, it } from 'vite-plus/test'
import { visitorKeys } from 'oxc-parser'
import { type Node } from '../../../utils/ast.ts'
import { parsedOf } from '../../../utils/ast.testing.ts'
import { itemAt } from '../../../utils/lookup.ts'
import { type CodePaths, codePathWalker, type Graph } from './analyzer.ts'

let parses = 0

const isNode = (value: unknown): value is Node => Boolean(value)

const pathsOf = (source: string): CodePaths => {
  const { program } = parsedOf(source, `fresh-${parses++}.js`)
  const walker = codePathWalker(program)
  const visit = (node: Node, parent: Node): void => {
    walker.enter(node, parent)
    for (const key of visitorKeys[node.type] ?? []) {
      const value: unknown = Reflect.get(node, key)
      for (const child of Array.isArray(value) ? value : [value]) {
        if (isNode(child)) visit(child, node)
      }
    }

    walker.exit(node, parent)
  }

  visit(program, program)
  expect(walker.faults).toEqual({ error: null })
  return walker
}

const graphsOf = (source: string): Graph[] => pathsOf(source).graphs

const arrowsOfGraph = (graph: Graph): string => {
  const nextOf = new Map(graph.segments.map((segment) => [segment.id, segment.next]))
  const stack: [string, number][] = [[graph.initial, 0]]
  const done = new Set<string>()
  let lastId: string | null = graph.initial
  let text = `initial->${graph.initial}`
  for (let item = stack.pop(); item; item = stack.pop()) {
    const [id, index] = item
    if (done.has(id) && index === 0) continue
    done.add(id)
    const next = nextOf.get(id)?.[index]
    if (!next) continue
    text += lastId === id ? `->${next}` : `;\n${id}->${next}`
    lastId = next
    stack.unshift([id, index + 1])
    stack.push([next, 0])
  }

  for (const id of graph.returned) {
    text += lastId === id ? '->final' : `;\n${id}->final`
    lastId = null
  }

  for (const id of graph.thrown) {
    text += lastId === id ? '->thrown' : `;\n${id}->thrown`
    lastId = null
  }

  return `${text};`
}

const arrowsOf = (source: string): string[] => graphsOf(source).map(arrowsOfGraph)

// Each code path's segments by id, each marked `!` when unreachable, with the segments after it.
const segmentsOf = (source: string): string[] => {
  return graphsOf(source).map((graph) => {
    return graph.segments
      .map(({ id, reachable, next }) => `${id}${reachable ? '' : '!'}>${next.join(',')}`)
      .toSorted()
      .join(' ')
  })
}

// Each code path's segments that loop back, with the segments they loop to.
const loopsOf = (source: string): string[] => {
  return graphsOf(source).map((graph) => {
    return graph.segments
      .filter(({ loops }) => loops.length > 0)
      .map(({ id, loops }) => `${id}>${loops.join(',')}`)
      .toSorted()
      .join(' ')
  })
}

// Each node in the order the walk leaves it, with the segments open as it leaves.
const exitsOf = (source: string): string => [...pathsOf(source).exits].map(([node, ids]) => `${node.type}:${ids.join(',')}`).join(' ')

// Each code path's segments with the types of the nodes listed in them, for code with no function, since a function's node is listed in the enclosing path too.
const nodesOf = (source: string): string[] => {
  return graphsOf(source).map((graph) => {
    return graph.segments
      .map(({ id, nodes }) => `${id}:${nodes.map((node) => node.type).join(',')}`)
      .toSorted()
      .join(' ')
  })
}

describe('fixtures', () => {
  it("ESLint's fixture assignment--do-while-and.js draws its code paths as ESLint does", { meta: { steps: 734 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_4;\ns1_3->s1_4->final;\n*/\ndo {\n    foo();\n} while (a &&= b);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nDoWhileStatement:enter"];\n    s1_2[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_4;\n    s1_3->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_2->s1_4;\ns1_3->s1_4->final;'])
  })

  it("ESLint's fixture assignment--do-while-or.js draws its code paths as ESLint does", { meta: { steps: 739 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_2;\ns1_3->s1_4->final;\n*/\ndo {\n    foo();\n} while (a ||= b);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nDoWhileStatement:enter"];\n    s1_2[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_2;\n    s1_3->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_2->s1_2;\ns1_3->s1_4->final;'])
  })

  it("ESLint's fixture assignment--do-while-qq.js draws its code paths as ESLint does", { meta: { steps: 747 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_2;\ns1_3->s1_4;\ns1_2->s1_4->final;\n*/\ndo {\n    foo();\n} while (a ??= b);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nDoWhileStatement:enter"];\n    s1_2[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_2;\n    s1_3->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_2->s1_2;\ns1_3->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--for-and-1.js draws its code paths as ESLint does", { meta: { steps: 958 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\ns1_3->s1_6->final;\n*/\nfor (init; a &&= b; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nForStatement:enter\\nIdentifier (init)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="Identifier (update)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\n    s1_3->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\ns1_3->s1_6->final;'])
  })

  it("ESLint's fixture assignment--for-and-2.js draws its code paths as ESLint does", { meta: { steps: 847 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;\n*/\nfor (init; a &&= b;) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nForStatement:enter\\nIdentifier (init)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;'])
  })

  it("ESLint's fixture assignment--for-or-1.js draws its code paths as ESLint does", { meta: { steps: 958 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_6->final;\n*/\nfor (init; a ||= b; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nForStatement:enter\\nIdentifier (init)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="Identifier (update)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\n    s1_3->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_6->final;'])
  })

  it("ESLint's fixture assignment--for-or-2.js draws its code paths as ESLint does", { meta: { steps: 847 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5->final;\n*/\nfor (init; a ||= b;) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nForStatement:enter\\nIdentifier (init)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5->final;'])
  })

  it("ESLint's fixture assignment--for-qq-1.js draws its code paths as ESLint does", { meta: { steps: 966 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_6;\ns1_2->s1_6->final;\n*/\nfor (init; a ??= b; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nForStatement:enter\\nIdentifier (init)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="Identifier (update)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\n    s1_3->s1_6;\n    s1_2->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_6;\ns1_2->s1_6->final;'])
  })

  it("ESLint's fixture assignment--for-qq-2.js draws its code paths as ESLint does", { meta: { steps: 855 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5;\ns1_2->s1_5->final;\n*/\nfor (init; a ??= b;) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nForStatement:enter\\nIdentifier (init)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5;\n    s1_2->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5;\ns1_2->s1_5->final;'])
  })

  it("ESLint's fixture assignment--if-and-1.js draws its code paths as ESLint does", { meta: { steps: 682 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\nif (a &&= b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--if-and-2.js draws its code paths as ESLint does", { meta: { steps: 980 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_4->s1_5;\ns1_2->s1_4;\ns1_5->final;\n*/\nif (a &&= b) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5;\n    s1_1->s1_4->s1_5;\n    s1_2->s1_4;\n    s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_4->s1_5;\ns1_2->s1_4;\ns1_5->final;'])
  })

  it("ESLint's fixture assignment--if-and-3.js draws its code paths as ESLint does", { meta: { steps: 1442 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_8->s1_9;\ns1_2->s1_8;\ns1_3->s1_8;\ns1_4->s1_6->s1_7;\ns1_9->final;\n*/\nif ((a &&= b) && c) {\n    d ? foo() : bar();\n} else {\n    baz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nConditionalExpression:enter\\nIdentifier (d)"];\n    s1_5[label="CallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit"];\n    s1_7[label="ConditionalExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_8[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (baz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="CallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\n    s1_1->s1_8->s1_9;\n    s1_2->s1_8;\n    s1_3->s1_8;\n    s1_4->s1_6->s1_7;\n    s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_8->s1_9;\ns1_2->s1_8;\ns1_3->s1_8;\ns1_4->s1_6->s1_7;\ns1_9->final;'])
  })

  it("ESLint's fixture assignment--if-or-1.js draws its code paths as ESLint does", { meta: { steps: 682 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;\n*/\nif (a ||= b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--if-or-2.js draws its code paths as ESLint does", { meta: { steps: 980 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_3;\ns1_2->s1_4->s1_5->final;\n*/\nif (a ||= b) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5;\n    s1_1->s1_3;\n    s1_2->s1_4->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_3;\ns1_2->s1_4->s1_5->final;'])
  })

  it("ESLint's fixture assignment--if-or-3.js draws its code paths as ESLint does", { meta: { steps: 1443 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_4;\ns1_2->s1_4;\ns1_3->s1_8->s1_9;\ns1_4->s1_6->s1_7;\ns1_9->final;\n*/\nif ((a ||= b) || c) {\n    d ? foo() : bar();\n} else {\n    baz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nConditionalExpression:enter\\nIdentifier (d)"];\n    s1_5[label="CallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit"];\n    s1_7[label="ConditionalExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_8[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (baz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="CallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\n    s1_1->s1_4;\n    s1_2->s1_4;\n    s1_3->s1_8->s1_9;\n    s1_4->s1_6->s1_7;\n    s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_4;\ns1_2->s1_4;\ns1_3->s1_8->s1_9;\ns1_4->s1_6->s1_7;\ns1_9->final;'])
  })

  it("ESLint's fixture assignment--if-qq-1.js draws its code paths as ESLint does", { meta: { steps: 690 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;\n*/\nif (a ??= b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_1->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;'])
  })

  it("ESLint's fixture assignment--if-qq-2.js draws its code paths as ESLint does", { meta: { steps: 988 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_3;\ns1_2->s1_4->s1_5;\ns1_1->s1_4;\ns1_5->final;\n*/\nif (a ??= b) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5;\n    s1_1->s1_3;\n    s1_2->s1_4->s1_5;\n    s1_1->s1_4;\n    s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_3;\ns1_2->s1_4->s1_5;\ns1_1->s1_4;\ns1_5->final;'])
  })

  it("ESLint's fixture assignment--logical-and-1.js draws its code paths as ESLint does", { meta: { steps: 556 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na &&= b && c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--logical-and-2.js draws its code paths as ESLint does", { meta: { steps: 556 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na &&= b || c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--logical-and-3.js draws its code paths as ESLint does", { meta: { steps: 562 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na &&= b ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--logical-or-1.js draws its code paths as ESLint does", { meta: { steps: 556 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ||= b && c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--logical-or-2.js draws its code paths as ESLint does", { meta: { steps: 556 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ||= b || c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--logical-or-3.js draws its code paths as ESLint does", { meta: { steps: 562 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ||= b ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--logical-qq-1.js draws its code paths as ESLint does", { meta: { steps: 562 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ??= b && c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--logical-qq-2.js draws its code paths as ESLint does", { meta: { steps: 562 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ??= b || c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--logical-qq-3.js draws its code paths as ESLint does", { meta: { steps: 568 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ??= b ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--multi-1.js draws its code paths as ESLint does", { meta: { steps: 565 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na &&= b &&= c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nAssignmentExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--multi-10.js draws its code paths as ESLint does", { meta: { steps: 1297 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_1->s1_3->s1_4->s1_9;\ns1_5->s1_7->s1_8;\ns1_9->final;\n*/\na[b ? c : d] ||= e[f ? g : h] = i;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (a)\\nConditionalExpression:enter\\nIdentifier (b)"];\n    s1_2[label="Identifier (c)"];\n    s1_4[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_5[label="AssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (e)\\nConditionalExpression:enter\\nIdentifier (f)"];\n    s1_6[label="Identifier (g)"];\n    s1_8[label="ConditionalExpression:exit\\nMemberExpression:exit\\nIdentifier (i)\\nAssignmentExpression:exit"];\n    s1_9[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="Identifier (d)"];\n    s1_7[label="Identifier (h)"];\n    initial->s1_1->s1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\n    s1_1->s1_3->s1_4->s1_9;\n    s1_5->s1_7->s1_8;\n    s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_1->s1_3->s1_4->s1_9;\ns1_5->s1_7->s1_8;\ns1_9->final;'])
  })

  it("ESLint's fixture assignment--multi-2.js draws its code paths as ESLint does", { meta: { steps: 565 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na &&= b ||= c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nAssignmentExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--multi-3.js draws its code paths as ESLint does", { meta: { steps: 565 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ||= b ||= c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nAssignmentExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--multi-4.js draws its code paths as ESLint does", { meta: { steps: 571 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ||= b ??= c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nAssignmentExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--multi-5.js draws its code paths as ESLint does", { meta: { steps: 577 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ??= b ??= c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nAssignmentExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--multi-6.js draws its code paths as ESLint does", { meta: { steps: 571 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ??= b &&= c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nAssignmentExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--multi-7.js draws its code paths as ESLint does", { meta: { steps: 726 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->final;\n*/\na ??= b ||= c &&= d;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="AssignmentExpression:enter\\nIdentifier (c)"];\n    s1_4[label="Identifier (d)\\nAssignmentExpression:exit\\nAssignmentExpression:exit"];\n    s1_5[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->final;'])
  })

  it("ESLint's fixture assignment--multi-8.js draws its code paths as ESLint does", { meta: { steps: 445 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->final;\n*/\na = b = c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)\\nAssignmentExpression:enter\\nIdentifier (b)\\nIdentifier (c)\\nAssignmentExpression:exit\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->final;'])
  })

  it("ESLint's fixture assignment--multi-9.js draws its code paths as ESLint does", { meta: { steps: 1295 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4->s1_5->s1_7->s1_8->s1_9;\ns1_1->s1_3->s1_4->s1_6->s1_7->s1_9->final;\n*/\na[b ? c : d] = e[f ? g : h] ||= i;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (a)\\nConditionalExpression:enter\\nIdentifier (b)"];\n    s1_2[label="Identifier (c)"];\n    s1_4[label="ConditionalExpression:exit\\nMemberExpression:exit\\nAssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (e)\\nConditionalExpression:enter\\nIdentifier (f)"];\n    s1_5[label="Identifier (g)"];\n    s1_7[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_8[label="Identifier (i)"];\n    s1_9[label="AssignmentExpression:exit\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="Identifier (d)"];\n    s1_6[label="Identifier (h)"];\n    initial->s1_1->s1_2->s1_4->s1_5->s1_7->s1_8->s1_9;\n    s1_1->s1_3->s1_4->s1_6->s1_7->s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_4->s1_5->s1_7->s1_8->s1_9;\ns1_1->s1_3->s1_4->s1_6->s1_7->s1_9->final;'])
  })

  it("ESLint's fixture assignment--nested-and-1.js draws its code paths as ESLint does", { meta: { steps: 554 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\n(a &&= b) && c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--nested-and-2.js draws its code paths as ESLint does", { meta: { steps: 555 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;\n*/\n(a &&= b) || c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--nested-and-3.js draws its code paths as ESLint does", { meta: { steps: 566 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;\n*/\n(a &&= b) ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_1->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;'])
  })

  it("ESLint's fixture assignment--nested-or-1.js draws its code paths as ESLint does", { meta: { steps: 554 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;\n*/\n(a ||= b) && c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--nested-or-2.js draws its code paths as ESLint does", { meta: { steps: 555 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\n(a ||= b) || c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--nested-or-3.js draws its code paths as ESLint does", { meta: { steps: 560 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\n(a ||= b) ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--nested-qq-1.js draws its code paths as ESLint does", { meta: { steps: 562 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;\n*/\n(a ??= b) && c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_1->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;'])
  })

  it("ESLint's fixture assignment--nested-qq-2.js draws its code paths as ESLint does", { meta: { steps: 563 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;\n*/\n(a ??= b) || c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_1->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;'])
  })

  it("ESLint's fixture assignment--nested-qq-3.js draws its code paths as ESLint does", { meta: { steps: 566 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\n(a ??= b) ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture assignment--simple-and-1.js draws its code paths as ESLint does", { meta: { steps: 410 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\na &&= b;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;'])
  })

  it("ESLint's fixture assignment--simple-and-2.js draws its code paths as ESLint does", { meta: { steps: 678 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6;\ns1_1->s1_6;\ns1_2->s1_4->s1_5;\ns1_6->final;\n*/\na &&= b ? c : d;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="ConditionalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_5[label="ConditionalExpression:exit"];\n    s1_6[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_4[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6;\n    s1_1->s1_6;\n    s1_2->s1_4->s1_5;\n    s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_6;\ns1_1->s1_6;\ns1_2->s1_4->s1_5;\ns1_6->final;'])
  })

  it("ESLint's fixture assignment--simple-and-3.js draws its code paths as ESLint does", { meta: { steps: 799 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4->s1_5->s1_6;\ns1_1->s1_3->s1_4->s1_6->final;\n*/\na[b ? c : d] &&= e;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (a)\\nConditionalExpression:enter\\nIdentifier (b)"];\n    s1_2[label="Identifier (c)"];\n    s1_4[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_5[label="Identifier (e)"];\n    s1_6[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_4->s1_5->s1_6;\n    s1_1->s1_3->s1_4->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_4->s1_5->s1_6;\ns1_1->s1_3->s1_4->s1_6->final;'])
  })

  it("ESLint's fixture assignment--simple-bitand.js draws its code paths as ESLint does", { meta: { steps: 336 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->final;\n*/\na &= b;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)\\nIdentifier (b)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->final;'])
  })

  it("ESLint's fixture assignment--simple-eq.js draws its code paths as ESLint does", { meta: { steps: 336 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->final;\n*/\na = b;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)\\nIdentifier (b)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->final;'])
  })

  it("ESLint's fixture assignment--simple-or-1.js draws its code paths as ESLint does", { meta: { steps: 410 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\na ||= b;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;'])
  })

  it("ESLint's fixture assignment--simple-or-2.js draws its code paths as ESLint does", { meta: { steps: 678 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6;\ns1_1->s1_6;\ns1_2->s1_4->s1_5;\ns1_6->final;\n*/\na ||= b ? c : d;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="ConditionalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_5[label="ConditionalExpression:exit"];\n    s1_6[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_4[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6;\n    s1_1->s1_6;\n    s1_2->s1_4->s1_5;\n    s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_6;\ns1_1->s1_6;\ns1_2->s1_4->s1_5;\ns1_6->final;'])
  })

  it("ESLint's fixture assignment--simple-or-3.js draws its code paths as ESLint does", { meta: { steps: 799 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4->s1_5->s1_6;\ns1_1->s1_3->s1_4->s1_6->final;\n*/\na[b ? c : d] ||= e;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (a)\\nConditionalExpression:enter\\nIdentifier (b)"];\n    s1_2[label="Identifier (c)"];\n    s1_4[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_5[label="Identifier (e)"];\n    s1_6[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_4->s1_5->s1_6;\n    s1_1->s1_3->s1_4->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_4->s1_5->s1_6;\ns1_1->s1_3->s1_4->s1_6->final;'])
  })

  it("ESLint's fixture assignment--simple-plus.js draws its code paths as ESLint does", { meta: { steps: 336 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->final;\n*/\na += b;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)\\nIdentifier (b)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->final;'])
  })

  it("ESLint's fixture assignment--simple-qq-1.js draws its code paths as ESLint does", { meta: { steps: 416 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\na ??= b;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;'])
  })

  it("ESLint's fixture assignment--simple-qq-2.js draws its code paths as ESLint does", { meta: { steps: 684 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6;\ns1_1->s1_6;\ns1_2->s1_4->s1_5;\ns1_6->final;\n*/\na ??= b ? c : d;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="ConditionalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_5[label="ConditionalExpression:exit"];\n    s1_6[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_4[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6;\n    s1_1->s1_6;\n    s1_2->s1_4->s1_5;\n    s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_6;\ns1_1->s1_6;\ns1_2->s1_4->s1_5;\ns1_6->final;'])
  })

  it("ESLint's fixture assignment--simple-qq-3.js draws its code paths as ESLint does", { meta: { steps: 805 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4->s1_5->s1_6;\ns1_1->s1_3->s1_4->s1_6->final;\n*/\na[b ? c : d] ??= e;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (a)\\nConditionalExpression:enter\\nIdentifier (b)"];\n    s1_2[label="Identifier (c)"];\n    s1_4[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_5[label="Identifier (e)"];\n    s1_6[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_4->s1_5->s1_6;\n    s1_1->s1_3->s1_4->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_4->s1_5->s1_6;\ns1_1->s1_3->s1_4->s1_6->final;'])
  })

  it("ESLint's fixture assignment--while-and.js draws its code paths as ESLint does", { meta: { steps: 748 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;\n*/\nwhile (a &&= b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nWhileStatement:enter"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;'])
  })

  it("ESLint's fixture assignment--while-or.js draws its code paths as ESLint does", { meta: { steps: 748 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5->final;\n*/\nwhile (a ||= b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nWhileStatement:enter"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5->final;'])
  })

  it("ESLint's fixture assignment--while-qq.js draws its code paths as ESLint does", { meta: { steps: 756 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5;\ns1_2->s1_5->final;\n*/\nwhile (a ??= b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nWhileStatement:enter"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5;\n    s1_2->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5;\ns1_2->s1_5->final;'])
  })

  it("ESLint's fixture block-and-break-1.js draws its code paths as ESLint does", { meta: { steps: 1141 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_4;\ns1_2->s1_5->final;\n*/\n\nA: {\n    if (a) {\n        break A;\n    }\n    foo();\n}\n\nbar();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nBlockStatement\\nIfStatement\\nIdentifier (a)"];\n    s1_2[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_4[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5;\n    s1_1->s1_4;\n    s1_2->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_4;\ns1_2->s1_5->final;'])
  })

  it("ESLint's fixture block-and-break-2.js draws its code paths as ESLint does", { meta: { steps: 2008 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9;\ns1_1->s1_4;\ns1_2->s1_9;\ns1_4->s1_7;\ns1_5->s1_8;\ns1_9->final;\n*/\n\nA: {\n    B: {\n        if (a) {\n            break A;\n        }\n        if (b) {\n            break B;\n        }\n        foo();\n    }\n    bar();\n}\n\nbaz();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nBlockStatement\\nLabeledStatement\\nIdentifier (B)\\nBlockStatement\\nIfStatement\\nIdentifier (a)"];\n    s1_2[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_4[label="IfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nBreakStatement\\nIdentifier (B)"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_8[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    s1_9[label="ExpressionStatement\\nCallExpression\\nIdentifier (baz)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9;\n    s1_1->s1_4;\n    s1_2->s1_9;\n    s1_4->s1_7;\n    s1_5->s1_8;\n    s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9;\ns1_1->s1_4;\ns1_2->s1_9;\ns1_4->s1_7;\ns1_5->s1_8;\ns1_9->final;'])
  })

  it("ESLint's fixture block-and-break-3.js draws its code paths as ESLint does", { meta: { steps: 686 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\n\nA: {\n    break A;\n}\n\nbar();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nBlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_2[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_3[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;'])
  })

  it("ESLint's fixture block-and-break-4.js draws its code paths as ESLint does", { meta: { steps: 629 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->final;\n*/\n\nA: foo();\nbar();\n\n/*DOT\ndigraph {\nnode[shape=box,style="rounded,filled",fillcolor=white];\ninitial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\nfinal[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\ns1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\ninitial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->final;'])
  })

  it("ESLint's fixture class-fields-init--arrow-function.js draws its code paths as ESLint does", { meta: { steps: 625 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s3_1->final;\n*/\n/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\nclass Foo { a = () => b }\n\n/*DOT\ndigraph {\nnode[shape=box,style="rounded,filled",fillcolor=white];\ninitial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\nfinal[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\ns3_1[label="ArrowFunctionExpression:enter\\nIdentifier (b)\\nArrowFunctionExpression:exit"];\ninitial->s3_1->final;\n}\n\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="ArrowFunctionExpression"];\n    initial->s2_1->final;\n}\n\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nPropertyDefinition:enter\\nIdentifier (a)\\nArrowFunctionExpression\\nPropertyDefinition:exit\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s3_1->final;', 'initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture class-fields-init--call-expression.js draws its code paths as ESLint does", { meta: { steps: 600 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\nclass Foo { a = b() }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="CallExpression:enter\\nIdentifier (b)\\nCallExpression:exit"];\n    initial->s2_1->final;\n}\n\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nPropertyDefinition:enter\\nIdentifier (a)\\nCallExpression\\nPropertyDefinition:exit\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture class-fields-init--conditional.js draws its code paths as ESLint does", { meta: { steps: 818 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->s2_2->s2_4;\ns2_1->s2_3->s2_4->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\n\nclass Foo { a = b ? c : d }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="ConditionalExpression:enter\\nIdentifier (b)"];\n    s2_2[label="Identifier (c)"];\n    s2_4[label="ConditionalExpression:exit"];\n    s2_3[label="Identifier (d)"];\n    initial->s2_1->s2_2->s2_4;\n    s2_1->s2_3->s2_4->final;\n}\n\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nPropertyDefinition:enter\\nIdentifier (a)\\nConditionalExpression\\nPropertyDefinition:exit\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->s2_2->s2_4;\ns2_1->s2_3->s2_4->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture class-fields-init--simple.js draws its code paths as ESLint does", { meta: { steps: 550 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\nclass Foo {\n    a = b;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="Identifier (b)"];\n    initial->s2_1->final;\n}\n\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nPropertyDefinition:enter\\nIdentifier (a)\\nIdentifier (b)\\nPropertyDefinition:exit\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture class-static-blocks--between-fields.js draws its code paths as ESLint does", { meta: { steps: 1997 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;\n*/\n/*expected\ninitial->s3_1->s3_2->s3_3->s3_4;\ns3_1->s3_4;\ns3_2->s3_4->final;\n*/\n/*expected\ninitial->s4_1->s4_2->s4_3->s4_4->s4_5;\ns4_1->s4_5;\ns4_2->s4_5;\ns4_3->s4_5->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { bar = a || b; static { x || y || z } baz = p || q || r || s; }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="LogicalExpression:enter\\nIdentifier (a)"];\n    s2_2[label="Identifier (b)"];\n    s2_3[label="LogicalExpression:exit"];\n    initial->s2_1->s2_2->s2_3;\n    s2_1->s2_3->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s3_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nIdentifier (x)"];\n    s3_2[label="Identifier (y)\\nLogicalExpression:exit"];\n    s3_3[label="Identifier (z)"];\n    s3_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s3_1->s3_2->s3_3->s3_4;\n    s3_1->s3_4;\n    s3_2->s3_4->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s4_1[label="LogicalExpression:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nIdentifier (p)"];\n    s4_2[label="Identifier (q)\\nLogicalExpression:exit"];\n    s4_3[label="Identifier (r)\\nLogicalExpression:exit"];\n    s4_4[label="Identifier (s)"];\n    s4_5[label="LogicalExpression:exit"];\n    initial->s4_1->s4_2->s4_3->s4_4->s4_5;\n    s4_1->s4_5;\n    s4_2->s4_5;\n    s4_3->s4_5->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nPropertyDefinition:enter\\nIdentifier (bar)\\nLogicalExpression\\nPropertyDefinition:exit\\nStaticBlock\\nPropertyDefinition:enter\\nIdentifier (baz)\\nLogicalExpression\\nPropertyDefinition:exit\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual([
      'initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;',
      'initial->s3_1->s3_2->s3_3->s3_4;\ns3_1->s3_4;\ns3_2->s3_4->final;',
      'initial->s4_1->s4_2->s4_3->s4_4->s4_5;\ns4_1->s4_5;\ns4_2->s4_5;\ns4_3->s4_5->final;',
      'initial->s1_1->final;',
    ])
  })

  it("ESLint's fixture class-static-blocks--between-methods.js draws its code paths as ESLint does", { meta: { steps: 2401 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;\n*/\n/*expected\ninitial->s3_1->s3_2->s3_3->s3_4;\ns3_1->s3_4;\ns3_2->s3_4->final;\n*/\n/*expected\ninitial->s4_1->s4_2->s4_3->s4_4->s4_5;\ns4_1->s4_5;\ns4_2->s4_5;\ns4_3->s4_5->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { bar () { a || b } static { x || y || z } baz() { p || q || r || s } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionExpression:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nIdentifier (a)"];\n    s2_2[label="Identifier (b)"];\n    s2_3[label="LogicalExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nFunctionExpression:exit"];\n    initial->s2_1->s2_2->s2_3;\n    s2_1->s2_3->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s3_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nIdentifier (x)"];\n    s3_2[label="Identifier (y)\\nLogicalExpression:exit"];\n    s3_3[label="Identifier (z)"];\n    s3_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s3_1->s3_2->s3_3->s3_4;\n    s3_1->s3_4;\n    s3_2->s3_4->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s4_1[label="FunctionExpression:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nIdentifier (p)"];\n    s4_2[label="Identifier (q)\\nLogicalExpression:exit"];\n    s4_3[label="Identifier (r)\\nLogicalExpression:exit"];\n    s4_4[label="Identifier (s)"];\n    s4_5[label="LogicalExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nFunctionExpression:exit"];\n    initial->s4_1->s4_2->s4_3->s4_4->s4_5;\n    s4_1->s4_5;\n    s4_2->s4_5;\n    s4_3->s4_5->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nMethodDefinition:enter\\nIdentifier (bar)\\nFunctionExpression\\nMethodDefinition:exit\\nStaticBlock\\nMethodDefinition:enter\\nIdentifier (baz)\\nFunctionExpression\\nMethodDefinition:exit\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual([
      'initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;',
      'initial->s3_1->s3_2->s3_3->s3_4;\ns3_1->s3_4;\ns3_2->s3_4->final;',
      'initial->s4_1->s4_2->s4_3->s4_4->s4_5;\ns4_1->s4_5;\ns4_2->s4_5;\ns4_3->s4_5->final;',
      'initial->s1_1->final;',
    ])
  })

  it("ESLint's fixture class-static-blocks--conditional.js draws its code paths as ESLint does", { meta: { steps: 1018 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->s2_2->s2_4;\ns2_1->s2_3->s2_4->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static { this.bar = a ? b : c; } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (bar)\\nMemberExpression:exit\\nConditionalExpression:enter\\nIdentifier (a)"];\n    s2_2[label="Identifier (b)"];\n    s2_4[label="ConditionalExpression:exit\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    s2_3[label="Identifier (c)"];\n    initial->s2_1->s2_2->s2_4;\n    s2_1->s2_3->s2_4->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->s2_2->s2_4;\ns2_1->s2_3->s2_4->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture class-static-blocks--empty.js draws its code paths as ESLint does", { meta: { steps: 370 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static {} }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture class-static-blocks--function-inside.js draws its code paths as ESLint does", { meta: { steps: 676 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s3_1->final;\n*/\n/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static { (p) => {} } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s3_1[label="ArrowFunctionExpression:enter\\nIdentifier (p)\\nBlockStatement\\nArrowFunctionExpression:exit"];\n    initial->s3_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nArrowFunctionExpression\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s3_1->final;', 'initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture class-static-blocks--if-else.js draws its code paths as ESLint does", { meta: { steps: 1458 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->s2_2->s2_4;\ns2_1->s2_3->s2_4->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static { if (bar) { this.baz = 1; } else { this.qux = 2; } } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock:enter\\nIfStatement:enter\\nIdentifier (bar)"];\n    s2_2[label="BlockStatement:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (baz)\\nMemberExpression:exit\\nLiteral (1)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s2_4[label="IfStatement:exit\\nStaticBlock:exit"];\n    s2_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (qux)\\nMemberExpression:exit\\nLiteral (2)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s2_1->s2_2->s2_4;\n    s2_1->s2_3->s2_4->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->s2_2->s2_4;\ns2_1->s2_3->s2_4->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture class-static-blocks--multiple-1.js draws its code paths as ESLint does", { meta: { steps: 1195 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s3_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static { this.bar = 1; } static { this.baz = 2; } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (bar)\\nMemberExpression:exit\\nLiteral (1)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s3_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (baz)\\nMemberExpression:exit\\nLiteral (2)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s3_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->final;', 'initial->s3_1->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture class-static-blocks--multiple-2.js draws its code paths as ESLint does", { meta: { steps: 1252 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3->s2_4;\ns2_1->s2_4;\ns2_2->s2_4->final;\n*/\n/*expected\ninitial->s3_1->s3_2->s3_3;\ns3_1->s3_3->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static { x || y || z } static { p || q } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nIdentifier (x)"];\n    s2_2[label="Identifier (y)\\nLogicalExpression:exit"];\n    s2_3[label="Identifier (z)"];\n    s2_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s2_1->s2_2->s2_3->s2_4;\n    s2_1->s2_4;\n    s2_2->s2_4->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s3_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nIdentifier (p)"];\n    s3_2[label="Identifier (q)"];\n    s3_3[label="LogicalExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s3_1->s3_2->s3_3;\n    s3_1->s3_3->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->s2_2->s2_3->s2_4;\ns2_1->s2_4;\ns2_2->s2_4->final;', 'initial->s3_1->s3_2->s3_3;\ns3_1->s3_3->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture class-static-blocks--simple.js draws its code paths as ESLint does", { meta: { steps: 750 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static { this.bar = baz; } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (bar)\\nMemberExpression:exit\\nIdentifier (baz)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture default-params--nest.js draws its code paths as ESLint does", { meta: { steps: 1453 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3->s2_4->s2_5;\ns2_1->s2_3->s2_5->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nfunction foo({a: {b = 0} = {}}) {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionDeclaration\\nIdentifier (foo)\\nObjectPattern\\nProperty\\nIdentifier (a)\\nAssignmentPattern\\nObjectPattern\\nProperty\\nIdentifier (b)\\nAssignmentPattern\\nIdentifier (b)"];\n    s2_2[label="Literal (0)"];\n    s2_3[label="AssignmentPattern:exit\\nProperty:exit\\nObjectPattern:exit"];\n    s2_4[label="ObjectExpression"];\n    s2_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s2_1->s2_2->s2_3->s2_4->s2_5;\n    s2_1->s2_3->s2_5->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nFunctionDeclaration\\nEmptyStatement"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_5;\ns2_1->s2_3->s2_5->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture default-params--simple.js draws its code paths as ESLint does", { meta: { steps: 789 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nfunction foo(a = 0) {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionDeclaration\\nIdentifier (foo)\\nAssignmentPattern\\nIdentifier (a)"];\n    s2_2[label="Literal (0)"];\n    s2_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s2_1->s2_2->s2_3;\n    s2_1->s2_3->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nFunctionDeclaration\\nEmptyStatement"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture do-while--break-always.js draws its code paths as ESLint does", { meta: { steps: 672 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_4;\ns1_3->s1_4->final;\n*/\ndo {\n    foo();\n    break;\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nIdentifier (a)"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_4;\n    s1_3->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_2->s1_4;\ns1_3->s1_4->final;'])
  })

  it("ESLint's fixture do-while--break-label.js draws its code paths as ESLint does", { meta: { steps: 1992 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_3->s1_6;\ns1_4->s1_11;\ns1_6->s1_9;\ns1_7->s1_10->s1_2;\ns1_9->s1_10->s1_11->final;\n*/\nA: do {\n    B: do {\n        if (c) {\n            break A;\n        }\n        if (d) {\n            break B;\n        }\n        foo();\n    } while (b);\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nDoWhileStatement"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_4[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="IfStatement\\nIdentifier (d)"];\n    s1_7[label="BlockStatement\\nBreakStatement\\nIdentifier (B)"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_9[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier (b)"];\n    s1_11[label="DoWhileStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_10[label="Identifier (a)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_3->s1_6;\n    s1_4->s1_11;\n    s1_6->s1_9;\n    s1_7->s1_10->s1_2;\n    s1_9->s1_10->s1_11->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_3->s1_6;\ns1_4->s1_11;\ns1_6->s1_9;\ns1_7->s1_10->s1_2;\ns1_9->s1_10->s1_11->final;'])
  })

  it("ESLint's fixture do-while--break-nest.js draws its code paths as ESLint does", { meta: { steps: 1226 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_3->s1_6;\ns1_4->s1_7->s1_2;\ns1_6->s1_7->s1_8->final;\n*/\ndo {\n    do {\n        if (c) {\n            break;\n        }\n        foo();\n    } while (b);\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nDoWhileStatement"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_4[label="BlockStatement\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier (b)"];\n    s1_7[label="Identifier (a)"];\n    s1_8[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_3->s1_6;\n    s1_4->s1_7->s1_2;\n    s1_6->s1_7->s1_8->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_3->s1_6;\ns1_4->s1_7->s1_2;\ns1_6->s1_7->s1_8->final;'])
  })

  it("ESLint's fixture do-while--break-simple.js draws its code paths as ESLint does", { meta: { steps: 925 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_5;\ns1_3->s1_6;\ns1_5->s1_6->final;\n*/\ndo {\n    if (b) {\n        break;\n    }\n    foo();\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_3[label="BlockStatement\\nBreakStatement"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_5[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier (a)"];\n    s1_6[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_5;\n    s1_3->s1_6;\n    s1_5->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_5;\ns1_3->s1_6;\ns1_5->s1_6->final;'])
  })

  it("ESLint's fixture do-while--continue-always.js draws its code paths as ESLint does", { meta: { steps: 700 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4->s1_5->final;\n*/\ndo {\n    foo();\n    continue;\n} while (a)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nContinueStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_4[label="Identifier (a)"];\n    s1_5[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4->s1_5->final;'])
  })

  it("ESLint's fixture do-while--continue-label.js draws its code paths as ESLint does", { meta: { steps: 2045 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_3->s1_6;\ns1_4->s1_12->s1_2;\ns1_6->s1_9;\ns1_7->s1_10->s1_11->s1_12->s1_13->final;\n*/\nA: do {\n    B: do {\n        if (c) {\n            continue A;\n        }\n        if (d) {\n            continue B;\n        }\n        foo();\n    } while (b);\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nDoWhileStatement"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_4[label="BlockStatement\\nContinueStatement\\nIdentifier (A)"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="IfStatement\\nIdentifier (d)"];\n    s1_7[label="BlockStatement\\nContinueStatement\\nIdentifier (B)"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_9[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_10[label="Identifier (b)"];\n    s1_12[label="Identifier (a)"];\n    s1_11[label="DoWhileStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    s1_13[label="DoWhileStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_3->s1_6;\n    s1_4->s1_12->s1_2;\n    s1_6->s1_9;\n    s1_7->s1_10->s1_11->s1_12->s1_13->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_3->s1_6;\ns1_4->s1_12->s1_2;\ns1_6->s1_9;\ns1_7->s1_10->s1_11->s1_12->s1_13->final;'])
  })

  it("ESLint's fixture do-while--continue-nest.js draws its code paths as ESLint does", { meta: { steps: 1250 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_3->s1_6;\ns1_4->s1_7->s1_8->s1_2;\ns1_8->s1_9->final;\n*/\ndo {\n    do {\n        if (c) {\n            continue;\n        }\n        foo();\n    } while (b);\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nDoWhileStatement"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_4[label="BlockStatement\\nContinueStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="Identifier (b)"];\n    s1_8[label="Identifier (a)"];\n    s1_9[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_3->s1_6;\n    s1_4->s1_7->s1_8->s1_2;\n    s1_8->s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_3->s1_6;\ns1_4->s1_7->s1_8->s1_2;\ns1_8->s1_9->final;'])
  })

  it("ESLint's fixture do-while--continue-simple.js draws its code paths as ESLint does", { meta: { steps: 949 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_5;\ns1_3->s1_6->s1_7->final;\n*/\ndo {\n    if (b) {\n        continue;\n    }\n    foo();\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_3[label="BlockStatement\\nContinueStatement"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_5[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="Identifier (a)"];\n    s1_7[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_5;\n    s1_3->s1_6->s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_5;\ns1_3->s1_6->s1_7->final;'])
  })

  it("ESLint's fixture do-while--empty.js draws its code paths as ESLint does", { meta: { steps: 372 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_2->s1_3->final;\n*/\ndo {\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nIdentifier (a)"];\n    s1_3[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_2->s1_3->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_2->s1_3->final;'])
  })

  it("ESLint's fixture do-while--simple.js draws its code paths as ESLint does", { meta: { steps: 578 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_2->s1_3->final;\n*/\ndo {\n    foo();\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier (a)"];\n    s1_3[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_2->s1_3->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_2->s1_3->final;'])
  })

  it("ESLint's fixture for--break-always.js draws its code paths as ESLint does", { meta: { steps: 1341 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_4->s1_2->s1_6;\ns1_3->s1_6->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    foo();\n    break;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_4->s1_2->s1_6;\n    s1_3->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_4->s1_2->s1_6;\ns1_3->s1_6->final;'])
  })

  it("ESLint's fixture for--break-label.js draws its code paths as ESLint does", { meta: { steps: 3324 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_7->s1_5;\ns1_2->s1_15;\ns1_5->s1_14->s1_4->s1_2;\ns1_6->s1_10;\ns1_8->s1_15;\ns1_10->s1_13;\ns1_11->s1_14;\ns1_15->final;\n*/\nA: for (var i = 0; i < 10; ++i) {\n    B: for (var j = 0; j < 10; ++j) {\n        if (c) {\n            break A;\n        }\n        if (d) {\n            break B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (j)\\nLiteral (0)"];\n    s1_5[label="BinaryExpression\\nIdentifier (j)\\nLiteral (10)"];\n    s1_6[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_10[label="IfStatement\\nIdentifier (d)"];\n    s1_11[label="BlockStatement\\nBreakStatement\\nIdentifier (B)"];\n    s1_12[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_13[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="UpdateExpression\\nIdentifier (j)"];\n    s1_15[label="ForStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_14[label="ForStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_7->s1_5;\n    s1_2->s1_15;\n    s1_5->s1_14->s1_4->s1_2;\n    s1_6->s1_10;\n    s1_8->s1_15;\n    s1_10->s1_13;\n    s1_11->s1_14;\n    s1_15->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_7->s1_5;\ns1_2->s1_15;\ns1_5->s1_14->s1_4->s1_2;\ns1_6->s1_10;\ns1_8->s1_15;\ns1_10->s1_13;\ns1_11->s1_14;\ns1_15->final;'])
  })

  it("ESLint's fixture for--break-nest.js draws its code paths as ESLint does", { meta: { steps: 2558 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_9->s1_10->s1_7->s1_5;\ns1_2->s1_12;\ns1_5->s1_11->s1_4->s1_2;\ns1_6->s1_10;\ns1_8->s1_11;\ns1_12->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    for (var j = 0; j < 10; ++j) {\n        if (c) {\n            break;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (j)\\nLiteral (0)"];\n    s1_5[label="BinaryExpression\\nIdentifier (j)\\nLiteral (10)"];\n    s1_6[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nBreakStatement"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="UpdateExpression\\nIdentifier (j)"];\n    s1_12[label="ForStatement:exit\\nProgram:exit"];\n    s1_11[label="ForStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_9->s1_10->s1_7->s1_5;\n    s1_2->s1_12;\n    s1_5->s1_11->s1_4->s1_2;\n    s1_6->s1_10;\n    s1_8->s1_11;\n    s1_12->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_9->s1_10->s1_7->s1_5;\ns1_2->s1_12;\ns1_5->s1_11->s1_4->s1_2;\ns1_6->s1_10;\ns1_8->s1_11;\ns1_12->final;'])
  })

  it("ESLint's fixture for--break-simple-no-test.js draws its code paths as ESLint does", { meta: { steps: 1325 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_4->s1_5->s1_6->s1_2->s1_3->s1_6;\ns1_4->s1_7->final;\n*/\nfor (var i = 0; ; ++i) {\n    if (b) {\n        break;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_2[label="UpdateExpression\\nIdentifier (i)"];\n    s1_7[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_4->s1_5->s1_6->s1_2->s1_3->s1_6;\n    s1_4->s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_4->s1_5->s1_6->s1_2->s1_3->s1_6;\ns1_4->s1_7->final;'])
  })

  it("ESLint's fixture for--break-simple-no-update.js draws its code paths as ESLint does", { meta: { steps: 1405 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\ns1_3->s1_6;\ns1_4->s1_7->final;\n*/\nfor (var i = 0; i < 10;) {\n    if (b) {\n        break;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\n    s1_3->s1_6;\n    s1_4->s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\ns1_3->s1_6;\ns1_4->s1_7->final;'])
  })

  it("ESLint's fixture for--break-simple.js draws its code paths as ESLint does", { meta: { steps: 1591 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_4->s1_2->s1_8;\ns1_3->s1_7;\ns1_5->s1_8->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    if (b) {\n        break;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nBreakStatement"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_8[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_4->s1_2->s1_8;\n    s1_3->s1_7;\n    s1_5->s1_8->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_4->s1_2->s1_8;\ns1_3->s1_7;\ns1_5->s1_8->final;'])
  })

  it("ESLint's fixture for--continue-always.js draws its code paths as ESLint does", { meta: { steps: 1348 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_6;\ns1_3->s1_5->s1_4;\ns1_6->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    foo();\n    continue;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nContinueStatement"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_6;\n    s1_3->s1_5->s1_4;\n    s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_6;\ns1_3->s1_5->s1_4;\ns1_6->final;'])
  })

  it("ESLint's fixture for--continue-label.js draws its code paths as ESLint does", { meta: { steps: 3343 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_4->s1_2->s1_15;\ns1_5->s1_14->s1_4;\ns1_6->s1_10->s1_11->s1_7->s1_5;\ns1_8->s1_9->s1_10->s1_13->s1_7;\ns1_11->s1_12->s1_13;\ns1_15->final;\n*/\nA: for (var i = 0; i < 10; ++i) {\n    B: for (var i = 0; i < 10; ++i) {\n        if (c) {\n            continue A;\n        }\n        if (d) {\n            continue B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_5[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_6[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nContinueStatement\\nIdentifier (A)"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_15[label="ForStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_14[label="ForStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    s1_10[label="IfStatement\\nIdentifier (d)"];\n    s1_11[label="BlockStatement\\nContinueStatement\\nIdentifier (B)"];\n    s1_7[label="UpdateExpression\\nIdentifier (i)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_13[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_12[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_4->s1_2->s1_15;\n    s1_5->s1_14->s1_4;\n    s1_6->s1_10->s1_11->s1_7->s1_5;\n    s1_8->s1_9->s1_10->s1_13->s1_7;\n    s1_11->s1_12->s1_13;\n    s1_15->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_4->s1_2->s1_15;\ns1_5->s1_14->s1_4;\ns1_6->s1_10->s1_11->s1_7->s1_5;\ns1_8->s1_9->s1_10->s1_13->s1_7;\ns1_11->s1_12->s1_13;\ns1_15->final;'])
  })

  it("ESLint's fixture for--continue-nest.js draws its code paths as ESLint does", { meta: { steps: 2565 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_7->s1_5;\ns1_2->s1_12;\ns1_5->s1_11->s1_4->s1_2;\ns1_6->s1_10->s1_7;\ns1_8->s1_9->s1_10;\ns1_12->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    for (var i = 0; i < 10; ++i) {\n        if (c) {\n            continue;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_5[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_6[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nContinueStatement"];\n    s1_7[label="UpdateExpression\\nIdentifier (i)"];\n    s1_12[label="ForStatement:exit\\nProgram:exit"];\n    s1_11[label="ForStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_7->s1_5;\n    s1_2->s1_12;\n    s1_5->s1_11->s1_4->s1_2;\n    s1_6->s1_10->s1_7;\n    s1_8->s1_9->s1_10;\n    s1_12->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_7->s1_5;\ns1_2->s1_12;\ns1_5->s1_11->s1_4->s1_2;\ns1_6->s1_10->s1_7;\ns1_8->s1_9->s1_10;\ns1_12->final;'])
  })

  it("ESLint's fixture for--continue-simple-no-test.js draws its code paths as ESLint does", { meta: { steps: 1335 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_4->s1_2->s1_3->s1_6->s1_2;\ns1_4->s1_5->s1_6->s1_7;\n*/\nfor (var i = 0; ; ++i) {\n    if (b) {\n        continue;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nContinueStatement"];\n    s1_2[label="UpdateExpression\\nIdentifier (i)"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_7[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_4->s1_2->s1_3->s1_6->s1_2;\n    s1_4->s1_5->s1_6->s1_7;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_4->s1_2->s1_3->s1_6->s1_2;\ns1_4->s1_5->s1_6->s1_7;'])
  })

  it("ESLint's fixture for--continue-simple-no-update.js draws its code paths as ESLint does", { meta: { steps: 1412 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_7;\ns1_3->s1_6->s1_2;\ns1_4->s1_5->s1_6;\ns1_7->final;\n*/\nfor (var i = 0; i < 10;) {\n    if (b) {\n        continue;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nContinueStatement"];\n    s1_7[label="ForStatement:exit\\nProgram:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_7;\n    s1_3->s1_6->s1_2;\n    s1_4->s1_5->s1_6;\n    s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_7;\ns1_3->s1_6->s1_2;\ns1_4->s1_5->s1_6;\ns1_7->final;'])
  })

  it("ESLint's fixture for--continue-simple.js draws its code paths as ESLint does", { meta: { steps: 1598 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_4->s1_2->s1_8;\ns1_3->s1_7->s1_4;\ns1_5->s1_6->s1_7;\ns1_8->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    if (b) {\n        continue;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nContinueStatement"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_8[label="ForStatement:exit\\nProgram:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_4->s1_2->s1_8;\n    s1_3->s1_7->s1_4;\n    s1_5->s1_6->s1_7;\n    s1_8->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_4->s1_2->s1_8;\ns1_3->s1_7->s1_4;\ns1_5->s1_6->s1_7;\ns1_8->final;'])
  })

  it("ESLint's fixture for--direct-nest.js draws its code paths as ESLint does", { meta: { steps: 2011 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_5;\ns1_2->s1_9;\ns1_5->s1_8->s1_4->s1_2;\ns1_9->final;\n*/\nfor (var i = 0; i < 10; ++i)\n    for (var j = 0; j < 10; ++j)\n        foo\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)\\nIdentifier:exit (i)\\nLiteral:exit (0)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)\\nIdentifier:exit (i)\\nLiteral:exit (10)\\nBinaryExpression:exit"];\n    s1_3[label="ForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (j)\\nLiteral (0)\\nIdentifier:exit (j)\\nLiteral:exit (0)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_5[label="BinaryExpression\\nIdentifier (j)\\nLiteral (10)\\nIdentifier:exit (j)\\nLiteral:exit (10)\\nBinaryExpression:exit"];\n    s1_6[label="ExpressionStatement\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nExpressionStatement:exit"];\n    s1_7[label="UpdateExpression\\nIdentifier (j)\\nIdentifier:exit (j)\\nUpdateExpression:exit"];\n    s1_9[label="ForStatement:exit\\nProgram:exit"];\n    s1_8[label="ForStatement:exit"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)\\nIdentifier:exit (i)\\nUpdateExpression:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_5;\n    s1_2->s1_9;\n    s1_5->s1_8->s1_4->s1_2;\n    s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_5;\ns1_2->s1_9;\ns1_5->s1_8->s1_4->s1_2;\ns1_9->final;'])
  })

  it("ESLint's fixture for--empty.js draws its code paths as ESLint does", { meta: { steps: 295 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_2->s1_3;\n*/\nfor (;;) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement"];\n    s1_2[label="BlockStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_2->s1_3;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_2->s1_3;'])
  })

  it("ESLint's fixture for--simple-fork-in-test-update.js draws its code paths as ESLint does", { meta: { steps: 1756 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_10->s1_2->s1_4->s1_5->s1_11;\ns1_7->s1_9->s1_10;\ns1_11->final;\n*/\nfor (var i = 0; i < 10 ? true : false; ++i ? 1 : 2) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="ConditionalExpression\\nBinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="Literal (true)"];\n    s1_5[label="ConditionalExpression:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="ConditionalExpression\\nUpdateExpression\\nIdentifier (i)"];\n    s1_8[label="Literal (1)"];\n    s1_10[label="ConditionalExpression:exit"];\n    s1_4[label="Literal (false)"];\n    s1_11[label="ForStatement:exit\\nProgram:exit"];\n    s1_9[label="Literal (2)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_10->s1_2->s1_4->s1_5->s1_11;\n    s1_7->s1_9->s1_10;\n    s1_11->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_10->s1_2->s1_4->s1_5->s1_11;\ns1_7->s1_9->s1_10;\ns1_11->final;'])
  })

  it("ESLint's fixture for--simple-no-test.js draws its code paths as ESLint does", { meta: { steps: 981 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_3->s1_4;\n*/\nfor (var i = 0; ; ++i) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_2[label="UpdateExpression\\nIdentifier (i)"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_3->s1_4;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_3->s1_4;'])
  })

  it("ESLint's fixture for--simple-no-update.js draws its code paths as ESLint does", { meta: { steps: 1083 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_4->final;\n*/\nfor (var i = 0; i < 10;) {\n    ++i;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nUpdateExpression\\nIdentifier (i)"];\n    s1_4[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_2->s1_4->final;'])
  })

  it("ESLint's fixture for--simple-test-true.js draws its code paths as ESLint does", { meta: { steps: 1085 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2;\ns1_3->s1_5;\n*/\nfor (var i = 0; true; ++i) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="Literal (true)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2;\n    s1_3->s1_5;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2;\ns1_3->s1_5;'])
  })

  it("ESLint's fixture for--simple.js draws its code paths as ESLint does", { meta: { steps: 1244 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_5[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5->final;'])
  })

  it("ESLint's fixture for-in--break-always.js draws its code paths as ESLint does", { meta: { steps: 1014 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_6->final;\n*/\nfor (var a in [0]) {\n    foo();\n    break;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_5->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_6->final;'])
  })

  it("ESLint's fixture for-in--break-label.js draws its code paths as ESLint does", { meta: { steps: 2670 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_5;\ns1_3->s1_15;\ns1_6->s1_14->s1_2;\ns1_7->s1_10;\ns1_8->s1_15;\ns1_10->s1_13;\ns1_11->s1_14;\ns1_13->s1_14->s1_15->final;\n*/\nA: for (var a in [0]) {\n    B: for (var b in [1]) {\n        if (c) {\n            break A;\n        }\n        if (d) {\n            break B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_10[label="IfStatement\\nIdentifier (d)"];\n    s1_11[label="BlockStatement\\nBreakStatement\\nIdentifier (B)"];\n    s1_12[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_13[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_15[label="ForInStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_14[label="ForInStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_5;\n    s1_3->s1_15;\n    s1_6->s1_14->s1_2;\n    s1_7->s1_10;\n    s1_8->s1_15;\n    s1_10->s1_13;\n    s1_11->s1_14;\n    s1_13->s1_14->s1_15->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_5;\ns1_3->s1_15;\ns1_6->s1_14->s1_2;\ns1_7->s1_10;\ns1_8->s1_15;\ns1_10->s1_13;\ns1_11->s1_14;\ns1_13->s1_14->s1_15->final;'])
  })

  it("ESLint's fixture for-in--break-nest.js draws its code paths as ESLint does", { meta: { steps: 1904 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_5;\ns1_3->s1_12;\ns1_6->s1_11->s1_2;\ns1_7->s1_10;\ns1_8->s1_11;\ns1_10->s1_11->s1_12->final;\n*/\nfor (var a in [0]) {\n    for (var b in [1]) {\n        if (c) {\n            break;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nBreakStatement"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_12[label="ForInStatement:exit\\nProgram:exit"];\n    s1_11[label="ForInStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_5;\n    s1_3->s1_12;\n    s1_6->s1_11->s1_2;\n    s1_7->s1_10;\n    s1_8->s1_11;\n    s1_10->s1_11->s1_12->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_5;\ns1_3->s1_12;\ns1_6->s1_11->s1_2;\ns1_7->s1_10;\ns1_8->s1_11;\ns1_10->s1_11->s1_12->final;'])
  })

  it("ESLint's fixture for-in--break-simple.js draws its code paths as ESLint does", { meta: { steps: 1264 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_6->s1_7->s1_2;\ns1_3->s1_8;\ns1_4->s1_7;\ns1_5->s1_8;\ns1_7->s1_8->final;\n*/\nfor (var a in [0]) {\n    if (b) {\n        break;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nBreakStatement"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_8[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_6->s1_7->s1_2;\n    s1_3->s1_8;\n    s1_4->s1_7;\n    s1_5->s1_8;\n    s1_7->s1_8->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_6->s1_7->s1_2;\ns1_3->s1_8;\ns1_4->s1_7;\ns1_5->s1_8;\ns1_7->s1_8->final;'])
  })

  it("ESLint's fixture for-in--continue-always.js draws its code paths as ESLint does", { meta: { steps: 1028 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_6;\ns1_4->s1_5->s1_2;\ns1_4->s1_6;\ns1_5->s1_6->final;\n*/\nfor (var a in [0]) {\n    foo();\n    continue;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nContinueStatement"];\n    s1_6[label="ForInStatement:exit\\nProgram:exit"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_2;\n    s1_3->s1_6;\n    s1_4->s1_5->s1_2;\n    s1_4->s1_6;\n    s1_5->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_6;\ns1_4->s1_5->s1_2;\ns1_4->s1_6;\ns1_5->s1_6->final;'])
  })

  it("ESLint's fixture for-in--continue-label.js draws its code paths as ESLint does", { meta: { steps: 2703 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_2;\ns1_3->s1_15;\ns1_6->s1_14->s1_2;\ns1_7->s1_10->s1_11->s1_5;\ns1_8->s1_9->s1_10;\ns1_14->s1_15;\ns1_10->s1_13->s1_5;\ns1_11->s1_12->s1_13;\ns1_8->s1_15;\ns1_13->s1_14;\ns1_11->s1_14;\ns1_15->final;\n*/\nA: for (var a in [0]) {\n    B: for (var b in [1]) {\n        if (c) {\n            continue A;\n        }\n        if (d) {\n            continue B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nContinueStatement\\nIdentifier (A)"];\n    s1_15[label="ForInStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_14[label="ForInStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    s1_10[label="IfStatement\\nIdentifier (d)"];\n    s1_11[label="BlockStatement\\nContinueStatement\\nIdentifier (B)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_13[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_12[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_2;\n    s1_3->s1_15;\n    s1_6->s1_14->s1_2;\n    s1_7->s1_10->s1_11->s1_5;\n    s1_8->s1_9->s1_10;\n    s1_14->s1_15;\n    s1_10->s1_13->s1_5;\n    s1_11->s1_12->s1_13;\n    s1_8->s1_15;\n    s1_13->s1_14;\n    s1_11->s1_14;\n    s1_15->final;\n}\n*/\n',
      ),
    ).toEqual([
      'initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_2;\ns1_3->s1_15;\ns1_6->s1_14->s1_2;\ns1_7->s1_10->s1_11->s1_5;\ns1_8->s1_9->s1_10;\ns1_14->s1_15;\ns1_10->s1_13->s1_5;\ns1_11->s1_12->s1_13;\ns1_8->s1_15;\ns1_13->s1_14;\ns1_11->s1_14;\ns1_15->final;',
    ])
  })

  it("ESLint's fixture for-in--continue-nest.js draws its code paths as ESLint does", { meta: { steps: 1918 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_5;\ns1_3->s1_12;\ns1_6->s1_11->s1_2;\ns1_7->s1_10->s1_5;\ns1_8->s1_9->s1_10;\ns1_11->s1_12;\ns1_10->s1_11;\ns1_8->s1_11;\ns1_12->final;\n*/\nfor (var a in [0]) {\n    for (var b in [1]) {\n        if (c) {\n            continue;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nContinueStatement"];\n    s1_12[label="ForInStatement:exit\\nProgram:exit"];\n    s1_11[label="ForInStatement:exit\\nBlockStatement:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_5;\n    s1_3->s1_12;\n    s1_6->s1_11->s1_2;\n    s1_7->s1_10->s1_5;\n    s1_8->s1_9->s1_10;\n    s1_11->s1_12;\n    s1_10->s1_11;\n    s1_8->s1_11;\n    s1_12->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_5;\ns1_3->s1_12;\ns1_6->s1_11->s1_2;\ns1_7->s1_10->s1_5;\ns1_8->s1_9->s1_10;\ns1_11->s1_12;\ns1_10->s1_11;\ns1_8->s1_11;\ns1_12->final;'])
  })

  it("ESLint's fixture for-in--continue-simple.js draws its code paths as ESLint does", { meta: { steps: 1278 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\ns1_3->s1_8;\ns1_4->s1_7->s1_2;\ns1_5->s1_6->s1_7->s1_8;\ns1_5->s1_8->final;\n*/\nfor (var a in [0]) {\n    if (b) {\n        continue;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nContinueStatement"];\n    s1_8[label="ForInStatement:exit\\nProgram:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\n    s1_3->s1_8;\n    s1_4->s1_7->s1_2;\n    s1_5->s1_6->s1_7->s1_8;\n    s1_5->s1_8->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\ns1_3->s1_8;\ns1_4->s1_7->s1_2;\ns1_5->s1_6->s1_7->s1_8;\ns1_5->s1_8->final;'])
  })

  it("ESLint's fixture for-in--direct-nest.js draws its code paths as ESLint does", { meta: { steps: 1207 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_5;\ns1_3->s1_9;\ns1_6->s1_8->s1_2;\ns1_7->s1_8->s1_9->final;\n*/\nfor (var a in {}) \n    for (var b in {})\n        foo;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ObjectExpression\\nObjectExpression:exit"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)\\nIdentifier:exit (a)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_4[label="ForInStatement"];\n    s1_6[label="ObjectExpression\\nObjectExpression:exit"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)\\nIdentifier:exit (b)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_7[label="ExpressionStatement\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nExpressionStatement:exit"];\n    s1_9[label="ForInStatement:exit\\nProgram:exit"];\n    s1_8[label="ForInStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_5;\n    s1_3->s1_9;\n    s1_6->s1_8->s1_2;\n    s1_7->s1_8->s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_5;\ns1_3->s1_9;\ns1_6->s1_8->s1_2;\ns1_7->s1_8->s1_9->final;'])
  })

  it("ESLint's fixture for-in--empty.js draws its code paths as ESLint does", { meta: { steps: 711 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;\n*/\nfor (var a in [0]) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement"];\n    s1_5[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_2;\n    s1_3->s1_5;\n    s1_4->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;'])
  })

  it("ESLint's fixture for-in--simple.js draws its code paths as ESLint does", { meta: { steps: 917 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;\n*/\nfor (var a in [0]) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_2;\n    s1_3->s1_5;\n    s1_4->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;'])
  })

  it("ESLint's fixture for-of--break-always.js draws its code paths as ESLint does", { meta: { steps: 1020 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_6->final;\n*/\nfor (var a of [0]) {\n    foo();\n    break;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_5->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_6->final;'])
  })

  it("ESLint's fixture for-of--break-label.js draws its code paths as ESLint does", { meta: { steps: 2682 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_5;\ns1_3->s1_15;\ns1_6->s1_14->s1_2;\ns1_7->s1_10;\ns1_8->s1_15;\ns1_10->s1_13;\ns1_11->s1_14;\ns1_13->s1_14->s1_15->final;\n*/\nA: for (var a of [0]) {\n    B: for (var b of [1]) {\n        if (c) {\n            break A;\n        }\n        if (d) {\n            break B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_10[label="IfStatement\\nIdentifier (d)"];\n    s1_11[label="BlockStatement\\nBreakStatement\\nIdentifier (B)"];\n    s1_12[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_13[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_15[label="ForInStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_14[label="ForInStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_5;\n    s1_3->s1_15;\n    s1_6->s1_14->s1_2;\n    s1_7->s1_10;\n    s1_8->s1_15;\n    s1_10->s1_13;\n    s1_11->s1_14;\n    s1_13->s1_14->s1_15->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_5;\ns1_3->s1_15;\ns1_6->s1_14->s1_2;\ns1_7->s1_10;\ns1_8->s1_15;\ns1_10->s1_13;\ns1_11->s1_14;\ns1_13->s1_14->s1_15->final;'])
  })

  it("ESLint's fixture for-of--break-nest.js draws its code paths as ESLint does", { meta: { steps: 1916 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_5;\ns1_3->s1_12;\ns1_6->s1_11->s1_2;\ns1_7->s1_10;\ns1_8->s1_11;\ns1_10->s1_11->s1_12->final;\n*/\nfor (var a of [0]) {\n    for (var b of [1]) {\n        if (c) {\n            break;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nBreakStatement"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_12[label="ForInStatement:exit\\nProgram:exit"];\n    s1_11[label="ForInStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_5;\n    s1_3->s1_12;\n    s1_6->s1_11->s1_2;\n    s1_7->s1_10;\n    s1_8->s1_11;\n    s1_10->s1_11->s1_12->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_5;\ns1_3->s1_12;\ns1_6->s1_11->s1_2;\ns1_7->s1_10;\ns1_8->s1_11;\ns1_10->s1_11->s1_12->final;'])
  })

  it("ESLint's fixture for-of--break-simple.js draws its code paths as ESLint does", { meta: { steps: 1270 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_6->s1_7->s1_2;\ns1_3->s1_8;\ns1_4->s1_7;\ns1_5->s1_8;\ns1_7->s1_8->final;\n*/\nfor (var a of [0]) {\n    if (b) {\n        break;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nBreakStatement"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_8[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_6->s1_7->s1_2;\n    s1_3->s1_8;\n    s1_4->s1_7;\n    s1_5->s1_8;\n    s1_7->s1_8->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_6->s1_7->s1_2;\ns1_3->s1_8;\ns1_4->s1_7;\ns1_5->s1_8;\ns1_7->s1_8->final;'])
  })

  it("ESLint's fixture for-of--continue-always.js draws its code paths as ESLint does", { meta: { steps: 1035 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_6;\ns1_4->s1_5->s1_2;\ns1_4->s1_6;\ns1_5->s1_6->final;\n*/\nfor (var a of [0]) {\n    foo();\n    continue;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nContinueStatement"];\n    s1_6[label="ForInStatement:exit\\nProgram:exit"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_2;\n    s1_3->s1_6;\n    s1_4->s1_5->s1_2;\n    s1_4->s1_6;\n    s1_5->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_6;\ns1_4->s1_5->s1_2;\ns1_4->s1_6;\ns1_5->s1_6->final;'])
  })

  it("ESLint's fixture for-of--continue-label.js draws its code paths as ESLint does", { meta: { steps: 2717 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_2;\ns1_3->s1_15;\ns1_6->s1_14->s1_2;\ns1_7->s1_10->s1_11->s1_5;\ns1_8->s1_9->s1_10;\ns1_14->s1_15;\ns1_10->s1_13->s1_5;\ns1_11->s1_12->s1_13;\ns1_8->s1_15;\ns1_13->s1_14;\ns1_11->s1_14;\ns1_15->final;\n*/\nA: for (var a of [0]) {\n    B: for (var b of [1]) {\n        if (c) {\n            continue A;\n        }\n        if (d) {\n            continue B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nContinueStatement\\nIdentifier (A)"];\n    s1_15[label="ForInStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_14[label="ForInStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    s1_10[label="IfStatement\\nIdentifier (d)"];\n    s1_11[label="BlockStatement\\nContinueStatement\\nIdentifier (B)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_13[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_12[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_2;\n    s1_3->s1_15;\n    s1_6->s1_14->s1_2;\n    s1_7->s1_10->s1_11->s1_5;\n    s1_8->s1_9->s1_10;\n    s1_14->s1_15;\n    s1_10->s1_13->s1_5;\n    s1_11->s1_12->s1_13;\n    s1_8->s1_15;\n    s1_13->s1_14;\n    s1_11->s1_14;\n    s1_15->final;\n}\n*/\n',
      ),
    ).toEqual([
      'initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_2;\ns1_3->s1_15;\ns1_6->s1_14->s1_2;\ns1_7->s1_10->s1_11->s1_5;\ns1_8->s1_9->s1_10;\ns1_14->s1_15;\ns1_10->s1_13->s1_5;\ns1_11->s1_12->s1_13;\ns1_8->s1_15;\ns1_13->s1_14;\ns1_11->s1_14;\ns1_15->final;',
    ])
  })

  it("ESLint's fixture for-of--continue-nest.js draws its code paths as ESLint does", { meta: { steps: 1931 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_5;\ns1_3->s1_12;\ns1_6->s1_11->s1_2;\ns1_7->s1_10->s1_5;\ns1_8->s1_9->s1_10;\ns1_11->s1_12;\ns1_10->s1_11;\ns1_8->s1_11;\ns1_12->final;\n*/\nfor (var a of [0]) {\n    for (var b of [1]) {\n        if (c) {\n            continue;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nContinueStatement"];\n    s1_12[label="ForInStatement:exit\\nProgram:exit"];\n    s1_11[label="ForInStatement:exit\\nBlockStatement:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_5;\n    s1_3->s1_12;\n    s1_6->s1_11->s1_2;\n    s1_7->s1_10->s1_5;\n    s1_8->s1_9->s1_10;\n    s1_11->s1_12;\n    s1_10->s1_11;\n    s1_8->s1_11;\n    s1_12->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_5;\ns1_3->s1_12;\ns1_6->s1_11->s1_2;\ns1_7->s1_10->s1_5;\ns1_8->s1_9->s1_10;\ns1_11->s1_12;\ns1_10->s1_11;\ns1_8->s1_11;\ns1_12->final;'])
  })

  it("ESLint's fixture for-of--continue-simple.js draws its code paths as ESLint does", { meta: { steps: 1285 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\ns1_3->s1_8;\ns1_4->s1_7->s1_2;\ns1_5->s1_6->s1_7->s1_8;\ns1_5->s1_8->final;\n*/\nfor (var a of [0]) {\n    if (b) {\n        continue;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nContinueStatement"];\n    s1_8[label="ForInStatement:exit\\nProgram:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\n    s1_3->s1_8;\n    s1_4->s1_7->s1_2;\n    s1_5->s1_6->s1_7->s1_8;\n    s1_5->s1_8->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\ns1_3->s1_8;\ns1_4->s1_7->s1_2;\ns1_5->s1_6->s1_7->s1_8;\ns1_5->s1_8->final;'])
  })

  it("ESLint's fixture for-of--direct-nest.js draws its code paths as ESLint does", { meta: { steps: 1219 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_5;\ns1_3->s1_9;\ns1_6->s1_8->s1_2;\ns1_7->s1_8->s1_9->final;\n*/\nfor (var a of []) \n    for (var b of [])\n        foo;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForOfStatement"];\n    s1_3[label="ArrayExpression\\nArrayExpression:exit"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)\\nIdentifier:exit (a)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_4[label="ForOfStatement"];\n    s1_6[label="ArrayExpression\\nArrayExpression:exit"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)\\nIdentifier:exit (b)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_7[label="ExpressionStatement\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nExpressionStatement:exit"];\n    s1_9[label="ForOfStatement:exit\\nProgram:exit"];\n    s1_8[label="ForOfStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_5;\n    s1_3->s1_9;\n    s1_6->s1_8->s1_2;\n    s1_7->s1_8->s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_5;\ns1_3->s1_9;\ns1_6->s1_8->s1_2;\ns1_7->s1_8->s1_9->final;'])
  })

  it("ESLint's fixture for-of--empty.js draws its code paths as ESLint does", { meta: { steps: 717 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;\n*/\nfor (var a of [0]) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement"];\n    s1_5[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_2;\n    s1_3->s1_5;\n    s1_4->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;'])
  })

  it("ESLint's fixture for-of--simple.js draws its code paths as ESLint does", { meta: { steps: 923 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;\n*/\nfor (var a of [0]) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_2;\n    s1_3->s1_5;\n    s1_4->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;'])
  })

  it("ESLint's fixture function--in-condition-expr.js draws its code paths as ESLint does", { meta: { steps: 841 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s3_1->final;\n*/\n/*expected\ninitial->s1_1->s1_2->s1_4;\ns1_1->s1_3->s1_4->final;\n*/\n(\n    foo ? function foo() {}\n        : function bar() {}\n)();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionExpression\\nIdentifier (foo)\\nBlockStatement"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s3_1[label="FunctionExpression\\nIdentifier (bar)\\nBlockStatement"];\n    initial->s3_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nExpressionStatement\\nCallExpression\\nConditionalExpression\\nIdentifier (foo)"];\n    s1_2[label="FunctionExpression"];\n    s1_4[label="ConditionalExpression:exit\\nCallExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="FunctionExpression"];\n    initial->s1_1->s1_2->s1_4;\n    s1_1->s1_3->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->final;', 'initial->s3_1->final;', 'initial->s1_1->s1_2->s1_4;\ns1_1->s1_3->s1_4->final;'])
  })

  it("ESLint's fixture function--in-logical-right.js draws its code paths as ESLint does", { meta: { steps: 698 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\nvar foo = native || function foo() {};\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionExpression\\nIdentifier (foo)\\nBlockStatement"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (foo)\\nLogicalExpression\\nIdentifier (native)"];\n    s1_2[label="FunctionExpression"];\n    s1_3[label="LogicalExpression:exit\\nVariableDeclarator:exit\\nVariableDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->final;', 'initial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;'])
  })

  it("ESLint's fixture function--new.js draws its code paths as ESLint does", { meta: { steps: 1250 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->s2_2->s2_4;\ns2_1->s2_3->s2_4->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nfunction Foo() { this.a = b ? c : d }; new Foo()\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionDeclaration:enter\\nIdentifier (Foo)\\nBlockStatement:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (a)\\nMemberExpression:exit\\nConditionalExpression:enter\\nIdentifier (b)"];\n    s2_2[label="Identifier (c)"];\n    s2_4[label="ConditionalExpression:exit\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nFunctionDeclaration:exit"];\n    s2_3[label="Identifier (d)"];\n    initial->s2_1->s2_2->s2_4;\n    s2_1->s2_3->s2_4->final;\n}\n \ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nFunctionDeclaration\\nEmptyStatement\\nExpressionStatement:enter\\nNewExpression:enter\\nIdentifier (Foo)\\nNewExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->s2_2->s2_4;\ns2_1->s2_3->s2_4->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture function--simple.js draws its code paths as ESLint does", { meta: { steps: 1044 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nfoo(0);\n\nfunction foo(a) {\n    console.log(a);\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionDeclaration\\nIdentifier (foo)\\nIdentifier (a)\\nBlockStatement\\nExpressionStatement\\nCallExpression\\nMemberExpression\\nIdentifier (console)\\nIdentifier (log)\\nIdentifier (a)"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLiteral (0)"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture generator-yield-return-1.js draws its code paths as ESLint does", { meta: { steps: 1292 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3->s2_4;\ns2_2->s2_4;\ns2_1->final;\ns2_4->final;\ns2_1->thrown;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\nfunction* generator(flag) {\n    yield 1;\n    if (flag) {\n        foo();\n    }\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s2_1[label="FunctionDeclaration:enter\\nIdentifier (generator)\\nIdentifier (flag)\\nBlockStatement:enter\\nExpressionStatement:enter\\nYieldExpression:enter\\nLiteral (1)"];\n    s2_2[label="YieldExpression:exit\\nExpressionStatement:exit\\nIfStatement:enter\\nIdentifier (flag)"];\n    s2_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s2_4[label="IfStatement:exit\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nFunctionDeclaration:exit"];\n    initial->s2_1->s2_2->s2_3->s2_4;\n    s2_2->s2_4;\n    s2_1->final;\n    s2_4->final;\n    s2_1->thrown;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nFunctionDeclaration\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->s2_2->s2_3->s2_4;\ns2_2->s2_4;\ns2_1->final;\ns2_4->final;\ns2_1->thrown;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture if-1.js draws its code paths as ESLint does", { meta: { steps: 525 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\nif (a) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nIdentifier (a)"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_3[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;'])
  })

  it("ESLint's fixture if-2.js draws its code paths as ESLint does", { meta: { steps: 823 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4;\ns1_1->s1_3->s1_4->final;\n*/\nif (a) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nIdentifier (a)"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_4;\n    s1_1->s1_3->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_4;\ns1_1->s1_3->s1_4->final;'])
  })

  it("ESLint's fixture if-3.js draws its code paths as ESLint does", { meta: { steps: 1542 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_9;\ns1_1->s1_3->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_3->s1_7->s1_8;\ns1_4->s1_6;\ns1_9->final;\n*/\nif (a) {\n    foo();\n} else if (b) {\n    if (c) {\n        bar();\n    }\n} else {\n    hoge();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_3[label="IfStatement\\nIdentifier (b)\\nIdentifier:exit (b)"];\n    s1_4[label="BlockStatement\\nIfStatement\\nIdentifier (c)\\nIdentifier:exit (c)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="IfStatement:exit\\nBlockStatement:exit"];\n    s1_8[label="IfStatement:exit"];\n    s1_7[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (hoge)\\nIdentifier:exit (hoge)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_9;\n    s1_1->s1_3->s1_4->s1_5->s1_6->s1_8->s1_9;\n    s1_3->s1_7->s1_8;\n    s1_4->s1_6;\n    s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_9;\ns1_1->s1_3->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_3->s1_7->s1_8;\ns1_4->s1_6;\ns1_9->final;'])
  })

  it("ESLint's fixture if-6.js draws its code paths as ESLint does", { meta: { steps: 1092 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6->s1_8->s1_9;\ns1_1->s1_9;\ns1_2->s1_7->s1_8;\ns1_3->s1_5->s1_6;\ns1_9->final;\n*/\nif (a)\n    if (b)\n        if (c)\n            foo;\n        else\n            bar;\n    else\n        baz;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="IfStatement\\nIdentifier (b)\\nIdentifier:exit (b)"];\n    s1_3[label="IfStatement\\nIdentifier (c)\\nIdentifier:exit (c)"];\n    s1_4[label="ExpressionStatement\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nExpressionStatement:exit"];\n    s1_6[label="IfStatement:exit"];\n    s1_8[label="IfStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_7[label="ExpressionStatement\\nIdentifier (baz)\\nIdentifier:exit (baz)\\nExpressionStatement:exit"];\n    s1_5[label="ExpressionStatement\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nExpressionStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6->s1_8->s1_9;\n    s1_1->s1_9;\n    s1_2->s1_7->s1_8;\n    s1_3->s1_5->s1_6;\n    s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_6->s1_8->s1_9;\ns1_1->s1_9;\ns1_2->s1_7->s1_8;\ns1_3->s1_5->s1_6;\ns1_9->final;'])
  })

  it("ESLint's fixture logical--and-qq.js draws its code paths as ESLint does", { meta: { steps: 557 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;\n*/\n(a && b) ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nLogicalExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_1->s1_4->final;\n}*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;'])
  })

  it("ESLint's fixture logical--do-while-and-1.js draws its code paths as ESLint does", { meta: { steps: 725 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_4;\ns1_3->s1_4->final;\n*/\ndo {\n    foo();\n} while (a && b);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_4;\n    s1_3->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_2->s1_4;\ns1_3->s1_4->final;'])
  })

  it("ESLint's fixture logical--do-while-and-2.js draws its code paths as ESLint does", { meta: { steps: 1013 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_6->final;\n*/\ndo {\n    foo();\n} while (a && b && c && d);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="Identifier (d)"];\n    s1_6[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_5->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_6->final;'])
  })

  it("ESLint's fixture logical--do-while-mix-1.js draws its code paths as ESLint does", { meta: { steps: 875 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_2;\ns1_4->s1_5->final;\n*/\ndo {\n    foo();\n} while (a && b || c);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_2;\n    s1_4->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_2;\ns1_4->s1_5->final;'])
  })

  it("ESLint's fixture logical--do-while-mix-2.js draws its code paths as ESLint does", { meta: { steps: 875 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;\n*/\ndo {\n    foo();\n} while (a || b && c);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="LogicalExpression\\nIdentifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_2;\n    s1_3->s1_5;\n    s1_4->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;'])
  })

  it("ESLint's fixture logical--do-while-or-1.js draws its code paths as ESLint does", { meta: { steps: 730 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_2;\ns1_3->s1_4->final;\n*/\ndo {\n    foo();\n} while (a || b);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_2;\n    s1_3->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_2->s1_2;\ns1_3->s1_4->final;'])
  })

  it("ESLint's fixture logical--do-while-or-2.js draws its code paths as ESLint does", { meta: { steps: 1030 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_2;\ns1_3->s1_2;\ns1_4->s1_2;\ns1_5->s1_6->final;\n*/\ndo {\n    foo();\n} while (a || b || c || d);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="Identifier (d)"];\n    s1_6[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_2;\n    s1_3->s1_2;\n    s1_4->s1_2;\n    s1_5->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_2;\ns1_3->s1_2;\ns1_4->s1_2;\ns1_5->s1_6->final;'])
  })

  it("ESLint's fixture logical--do-while-qq-1.js draws its code paths as ESLint does", { meta: { steps: 738 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_2;\ns1_3->s1_4;\ns1_2->s1_4->final;\n*/\ndo {\n    foo();\n} while (a ?? b);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nIdentifier:exit (a)"];\n    s1_3[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_2;\n    s1_3->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_2->s1_2;\ns1_3->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture logical--do-while-qq-2.js draws its code paths as ESLint does", { meta: { steps: 1052 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_2;\ns1_3->s1_2;\ns1_4->s1_2;\ns1_5->s1_6;\ns1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6->final;\n*/\ndo {\n    foo();\n} while (a ?? b ?? c ?? d);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nIdentifier:exit (a)"];\n    s1_3[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_4[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit"];\n    s1_5[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_6[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_2;\n    s1_3->s1_2;\n    s1_4->s1_2;\n    s1_5->s1_6;\n    s1_2->s1_6;\n    s1_3->s1_6;\n    s1_4->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_2;\ns1_3->s1_2;\ns1_4->s1_2;\ns1_5->s1_6;\ns1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6->final;'])
  })

  it("ESLint's fixture logical--for-and-1.js draws its code paths as ESLint does", { meta: { steps: 949 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\ns1_3->s1_6->final;\n*/\nfor (init; a && b; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="Identifier (update)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\n    s1_3->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\ns1_3->s1_6->final;'])
  })

  it("ESLint's fixture logical--for-and-2.js draws its code paths as ESLint does", { meta: { steps: 1237 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_2->s1_8;\ns1_3->s1_8;\ns1_4->s1_8;\ns1_5->s1_8->final;\n*/\nfor (init; a && b && c && d; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="Identifier (d)"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="Identifier (update)"];\n    s1_8[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_2->s1_8;\n    s1_3->s1_8;\n    s1_4->s1_8;\n    s1_5->s1_8->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_2->s1_8;\ns1_3->s1_8;\ns1_4->s1_8;\ns1_5->s1_8->final;'])
  })

  it("ESLint's fixture logical--for-and-3.js draws its code paths as ESLint does", { meta: { steps: 838 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;\n*/\nfor (init; a && b;) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;'])
  })

  it("ESLint's fixture logical--for-mix-1.js draws its code paths as ESLint does", { meta: { steps: 1094 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_4;\ns1_3->s1_5;\ns1_4->s1_7->final;\n*/\nfor (init; a && b || c; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="Identifier (update)"];\n    s1_7[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_4;\n    s1_3->s1_5;\n    s1_4->s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_4;\ns1_3->s1_5;\ns1_4->s1_7->final;'])
  })

  it("ESLint's fixture logical--for-mix-2.js draws its code paths as ESLint does", { meta: { steps: 1094 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_5;\ns1_3->s1_7;\ns1_4->s1_7->final;\n*/\nfor (init; a || b && c; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="LogicalExpression\\nIdentifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="Identifier (update)"];\n    s1_7[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_5;\n    s1_3->s1_7;\n    s1_4->s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_5;\ns1_3->s1_7;\ns1_4->s1_7->final;'])
  })

  it("ESLint's fixture logical--for-mix-3.js draws its code paths as ESLint does", { meta: { steps: 983 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_5;\ns1_4->s1_6->final;\n*/\nfor (init; a && b || c;) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\n    s1_3->s1_5;\n    s1_4->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_5;\ns1_4->s1_6->final;'])
  })

  it("ESLint's fixture logical--for-or-1.js draws its code paths as ESLint does", { meta: { steps: 949 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_6->final;\n*/\nfor (init; a || b; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="Identifier (update)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\n    s1_3->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_6->final;'])
  })

  it("ESLint's fixture logical--for-or-2.js draws its code paths as ESLint does", { meta: { steps: 1239 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_8->final;\n*/\nfor (init; a || b || c || d; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="Identifier (d)"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="Identifier (update)"];\n    s1_8[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_2->s1_6;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_5->s1_8->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_8->final;'])
  })

  it("ESLint's fixture logical--for-or-3.js draws its code paths as ESLint does", { meta: { steps: 838 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5->final;\n*/\nfor (init; a || b;) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5->final;'])
  })

  it("ESLint's fixture logical--if-and-1.js draws its code paths as ESLint does", { meta: { steps: 673 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\nif (a && b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture logical--if-and-2.js draws its code paths as ESLint does", { meta: { steps: 971 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_4->s1_5;\ns1_2->s1_4;\ns1_5->final;\n*/\nif (a && b) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_5;\n    s1_1->s1_4->s1_5;\n    s1_2->s1_4;\n    s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_4->s1_5;\ns1_2->s1_4;\ns1_5->final;'])
  })

  it("ESLint's fixture logical--if-and-3.js draws its code paths as ESLint does", { meta: { steps: 1590 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_9;\ns1_1->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_2->s1_4->s1_7->s1_8;\ns1_5->s1_7;\ns1_9->final;\n\n*/\nif (a && b) {\n    foo();\n} else if (c && d) {\n    bar();\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="IfStatement\\nLogicalExpression\\nIdentifier (c)\\nIdentifier:exit (c)"];\n    s1_5[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_8[label="IfStatement:exit"];\n    s1_7[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (qiz)\\nIdentifier:exit (qiz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_9;\n    s1_1->s1_4->s1_5->s1_6->s1_8->s1_9;\n    s1_2->s1_4->s1_7->s1_8;\n    s1_5->s1_7;\n    s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_9;\ns1_1->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_2->s1_4->s1_7->s1_8;\ns1_5->s1_7;\ns1_9->final;'])
  })

  it("ESLint's fixture logical--if-and-4.js draws its code paths as ESLint does", { meta: { steps: 1259 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\ns1_1->s1_6->s1_7;\ns1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_7->final;\n*/\nif (a && b && c && d) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="IfStatement:exit\\nProgram:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\n    s1_1->s1_6->s1_7;\n    s1_2->s1_6;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\ns1_1->s1_6->s1_7;\ns1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_7->final;'])
  })

  it("ESLint's fixture logical--if-and-5.js draws its code paths as ESLint does", { meta: { steps: 1665 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_8->s1_9;\ns1_2->s1_8;\ns1_3->s1_6->s1_7;\ns1_4->s1_6;\ns1_9->final;\n*/\nif (a && b) {\n    if (c && d) {\n        foo();\n    } else {\n        bar();\n    }\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nLogicalExpression\\nIdentifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="IfStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_8[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (qiz)"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\n    s1_1->s1_8->s1_9;\n    s1_2->s1_8;\n    s1_3->s1_6->s1_7;\n    s1_4->s1_6;\n    s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_8->s1_9;\ns1_2->s1_8;\ns1_3->s1_6->s1_7;\ns1_4->s1_6;\ns1_9->final;'])
  })

  it("ESLint's fixture logical--if-mix-1.js draws its code paths as ESLint does", { meta: { steps: 1116 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_3->s1_5->s1_6->final;\n*/\nif (a && b || c) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="IfStatement:exit\\nProgram:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_3->s1_5->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_3->s1_5->s1_6->final;'])
  })

  it("ESLint's fixture logical--if-mix-2.js draws its code paths as ESLint does", { meta: { steps: 1116 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_4;\ns1_2->s1_5->s1_6;\ns1_3->s1_5;\ns1_6->final;\n*/\nif (a || b && c) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="IfStatement:exit\\nProgram:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_4;\n    s1_2->s1_5->s1_6;\n    s1_3->s1_5;\n    s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_4;\ns1_2->s1_5->s1_6;\ns1_3->s1_5;\ns1_6->final;'])
  })

  it("ESLint's fixture logical--if-mix-and-qq-1.js draws its code paths as ESLint does", { meta: { steps: 1129 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_3->s1_5->s1_6;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_6->final;\n*/\nif ((a && b) ?? c) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="IfStatement:exit\\nProgram:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_3->s1_5->s1_6;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_3->s1_5->s1_6;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_6->final;'])
  })

  it("ESLint's fixture logical--if-mix-and-qq-2.js draws its code paths as ESLint does", { meta: { steps: 1124 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_5->s1_6;\ns1_2->s1_4;\ns1_3->s1_5;\ns1_2->s1_5;\ns1_6->final;\n*/\nif (a && (b ?? c)) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="LogicalExpression\\nIdentifier (b)\\nIdentifier:exit (b)"];\n    s1_3[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="IfStatement:exit\\nProgram:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_5->s1_6;\n    s1_2->s1_4;\n    s1_3->s1_5;\n    s1_2->s1_5;\n    s1_6->final;\n} \n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_5->s1_6;\ns1_2->s1_4;\ns1_3->s1_5;\ns1_2->s1_5;\ns1_6->final;'])
  })

  it("ESLint's fixture logical--if-mix-or-qq-1.js draws its code paths as ESLint does", { meta: { steps: 1123 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_4;\ns1_2->s1_4;\ns1_3->s1_5->s1_6;\ns1_2->s1_5;\ns1_6->final;\n*/\nif ((a || b) ?? c) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="IfStatement:exit\\nProgram:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_4;\n    s1_2->s1_4;\n    s1_3->s1_5->s1_6;\n    s1_2->s1_5;\n    s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_4;\ns1_2->s1_4;\ns1_3->s1_5->s1_6;\ns1_2->s1_5;\ns1_6->final;'])
  })

  it("ESLint's fixture logical--if-mix-or-qq-2.js draws its code paths as ESLint does", { meta: { steps: 1124 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_4;\ns1_2->s1_4;\ns1_3->s1_5->s1_6;\ns1_2->s1_5;\ns1_6->final;\n*/\nif (a || (b ?? c)) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="IfStatement:exit\\nProgram:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_4;\n    s1_2->s1_4;\n    s1_3->s1_5->s1_6;\n    s1_2->s1_5;\n    s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_4;\ns1_2->s1_4;\ns1_3->s1_5->s1_6;\ns1_2->s1_5;\ns1_6->final;'])
  })

  it("ESLint's fixture logical--if-or-1.js draws its code paths as ESLint does", { meta: { steps: 673 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;\n*/\nif (a || b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture logical--if-or-2.js draws its code paths as ESLint does", { meta: { steps: 971 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_3;\ns1_2->s1_4->s1_5->final;\n*/\nif (a || b) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_5;\n    s1_1->s1_3;\n    s1_2->s1_4->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_3;\ns1_2->s1_4->s1_5->final;'])
  })

  it("ESLint's fixture logical--if-or-3.js draws its code paths as ESLint does", { meta: { steps: 1590 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_9;\ns1_1->s1_3;\ns1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_4->s1_6;\ns1_5->s1_7->s1_8;\ns1_9->final;\n*/\nif (a || b) {\n    foo();\n} else if (c || d) {\n    bar();\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="IfStatement\\nLogicalExpression\\nIdentifier (c)\\nIdentifier:exit (c)"];\n    s1_5[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_8[label="IfStatement:exit"];\n    s1_7[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (qiz)\\nIdentifier:exit (qiz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_9;\n    s1_1->s1_3;\n    s1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\n    s1_4->s1_6;\n    s1_5->s1_7->s1_8;\n    s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_9;\ns1_1->s1_3;\ns1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_4->s1_6;\ns1_5->s1_7->s1_8;\ns1_9->final;'])
  })

  it("ESLint's fixture logical--if-or-4.js draws its code paths as ESLint does", { meta: { steps: 1261 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5;\ns1_4->s1_6->s1_7->final;\n*/\nif (a || b || c || d) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="IfStatement:exit\\nProgram:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5;\n    s1_4->s1_6->s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5;\ns1_4->s1_6->s1_7->final;'])
  })

  it("ESLint's fixture logical--if-or-5.js draws its code paths as ESLint does", { meta: { steps: 1665 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_3;\ns1_2->s1_8->s1_9;\ns1_3->s1_5;\ns1_4->s1_6->s1_7;\ns1_9->final;\n*/\nif (a || b) {\n    if (c || d) {\n        foo();\n    } else {\n        bar();\n    }\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nLogicalExpression\\nIdentifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="IfStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_8[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (qiz)"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\n    s1_1->s1_3;\n    s1_2->s1_8->s1_9;\n    s1_3->s1_5;\n    s1_4->s1_6->s1_7;\n    s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_3;\ns1_2->s1_8->s1_9;\ns1_3->s1_5;\ns1_4->s1_6->s1_7;\ns1_9->final;'])
  })

  it("ESLint's fixture logical--if-qdot-1.js draws its code paths as ESLint does", { meta: { steps: 1849 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_9->s1_11;\ns1_1->s1_3->s1_10->s1_11;\ns1_4->s1_6->s1_8->s1_9;\ns1_11->final;\n*/\nif (obj?.foo) {\n    if (obj?.bar) {\n        foo();\n    } else {\n        bar();\n    }\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nChainExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="Identifier (foo)\\nMemberExpression:exit"];\n    s1_3[label="ChainExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nIfStatement:enter\\nChainExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_5[label="Identifier (bar)\\nMemberExpression:exit"];\n    s1_6[label="ChainExpression:exit"];\n    s1_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];        \n    s1_9[label="IfStatement:exit\\nBlockStatement:exit"];\n    s1_11[label="IfStatement:exit\\nProgram:exit"];\n    s1_10[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (qiz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];       \n    s1_8[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];        \n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_9->s1_11;\n    s1_1->s1_3->s1_10->s1_11;\n    s1_4->s1_6->s1_8->s1_9;\n    s1_11->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_9->s1_11;\ns1_1->s1_3->s1_10->s1_11;\ns1_4->s1_6->s1_8->s1_9;\ns1_11->final;'])
  })

  it("ESLint's fixture logical--if-qq-1.js draws its code paths as ESLint does", { meta: { steps: 681 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;\n*/\nif (a ?? b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_1->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;'])
  })

  it("ESLint's fixture logical--if-qq-2.js draws its code paths as ESLint does", { meta: { steps: 979 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_3;\ns1_2->s1_4->s1_5;\ns1_1->s1_4;\ns1_5->final;\n*/\nif (a ?? b) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5;\n    s1_1->s1_3;\n    s1_2->s1_4->s1_5;\n    s1_1->s1_4;\n    s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_3;\ns1_2->s1_4->s1_5;\ns1_1->s1_4;\ns1_5->final;'])
  })

  it("ESLint's fixture logical--if-qq-3.js draws its code paths as ESLint does", { meta: { steps: 1606 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_9;\ns1_1->s1_3;\ns1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_1->s1_4->s1_6;\ns1_5->s1_7->s1_8;\ns1_4->s1_7;\ns1_9->final;\n*/\nif (a ?? b) {\n    foo();\n} else if (c ?? d) {\n    bar();\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="IfStatement\\nLogicalExpression\\nIdentifier (c)\\nIdentifier:exit (c)"];\n    s1_5[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_8[label="IfStatement:exit"];\n    s1_7[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (qiz)\\nIdentifier:exit (qiz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_9;\n    s1_1->s1_3;\n    s1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\n    s1_1->s1_4->s1_6;\n    s1_5->s1_7->s1_8;\n    s1_4->s1_7;\n    s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_9;\ns1_1->s1_3;\ns1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_1->s1_4->s1_6;\ns1_5->s1_7->s1_8;\ns1_4->s1_7;\ns1_9->final;'])
  })

  it("ESLint's fixture logical--if-qq-4.js draws its code paths as ESLint does", { meta: { steps: 1283 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5;\ns1_4->s1_6->s1_7;\ns1_1->s1_6;\ns1_2->s1_6;\ns1_3->s1_6;\ns1_7->final;\n*/\nif (a ?? b ?? c ?? d) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit"];\n    s1_4[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_7[label="IfStatement:exit\\nProgram:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5;\n    s1_4->s1_6->s1_7;\n    s1_1->s1_6;\n    s1_2->s1_6;\n    s1_3->s1_6;\n    s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5;\ns1_4->s1_6->s1_7;\ns1_1->s1_6;\ns1_2->s1_6;\ns1_3->s1_6;\ns1_7->final;'])
  })

  it("ESLint's fixture logical--if-qq-5.js draws its code paths as ESLint does", { meta: { steps: 1681 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_3;\ns1_2->s1_8->s1_9;\ns1_3->s1_5;\ns1_4->s1_6->s1_7;\ns1_1->s1_8;\ns1_3->s1_6;\ns1_9->final;\n*/\nif (a ?? b) {\n    if (c ?? d) {\n        foo();\n    } else {\n        bar();\n    }\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="BlockStatement\\nIfStatement\\nLogicalExpression\\nIdentifier (c)\\nIdentifier:exit (c)"];\n    s1_4[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_7[label="IfStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_8[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (qiz)\\nIdentifier:exit (qiz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\n    s1_1->s1_3;\n    s1_2->s1_8->s1_9;\n    s1_3->s1_5;\n    s1_4->s1_6->s1_7;\n    s1_1->s1_8;\n    s1_3->s1_6;\n    s1_9->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_3;\ns1_2->s1_8->s1_9;\ns1_3->s1_5;\ns1_4->s1_6->s1_7;\ns1_1->s1_8;\ns1_3->s1_6;\ns1_9->final;'])
  })

  it("ESLint's fixture logical--simple-1.js draws its code paths as ESLint does", { meta: { steps: 691 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->final;\n*/\na || b || c || d;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nExpressionStatement\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->final;'])
  })

  it("ESLint's fixture logical--simple-2.js draws its code paths as ESLint does", { meta: { steps: 691 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->final;\n*/\na || b || (c || d);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nExpressionStatement\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="LogicalExpression\\nIdentifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->final;'])
  })

  it("ESLint's fixture logical--simple-3.js draws its code paths as ESLint does", { meta: { steps: 707 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->final;\n*/\na ?? b ?? c ?? d;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nExpressionStatement\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->final;'])
  })

  it("ESLint's fixture logical--while-and-1.js draws its code paths as ESLint does", { meta: { steps: 739 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;\n*/\nwhile (a && b) {\n    foo();\n}\n\n/*DOT\ndigraph {\nnode[shape=box,style="rounded,filled",fillcolor=white];\ninitial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\nfinal[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\ns1_1[label="Program\\nWhileStatement"];\ns1_2[label="LogicalExpression\\nIdentifier (a)"];\ns1_3[label="Identifier (b)"];\ns1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\ns1_5[label="WhileStatement:exit\\nProgram:exit"];\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;'])
  })

  it("ESLint's fixture logical--while-and-2.js draws its code paths as ESLint does", { meta: { steps: 1027 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_5->s1_7->final;\n*/\nwhile (a && b && c && d) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="Identifier (d)"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\n    s1_3->s1_7;\n    s1_4->s1_7;\n    s1_5->s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_5->s1_7->final;'])
  })

  it("ESLint's fixture logical--while-mix-1.js draws its code paths as ESLint does", { meta: { steps: 884 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_5;\ns1_4->s1_6->final;\n*/\nwhile (a && b || c) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\n    s1_3->s1_5;\n    s1_4->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_5;\ns1_4->s1_6->final;'])
  })

  it("ESLint's fixture logical--while-mix-2.js draws its code paths as ESLint does", { meta: { steps: 884 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_5;\ns1_3->s1_6;\ns1_4->s1_6->final;\n*/\nwhile (a || b && c) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="LogicalExpression\\nIdentifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_5;\n    s1_3->s1_6;\n    s1_4->s1_6->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_5;\ns1_3->s1_6;\ns1_4->s1_6->final;'])
  })

  it("ESLint's fixture logical--while-or-1.js draws its code paths as ESLint does", { meta: { steps: 739 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5->final;\n*/\nwhile (a || b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5->final;'])
  })

  it("ESLint's fixture logical--while-or-2.js draws its code paths as ESLint does", { meta: { steps: 1029 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_7->final;\n*/\nwhile (a || b || c || d) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="Identifier (d)"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_6;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_5->s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_7->final;'])
  })

  it("ESLint's fixture logical--while-qq-1.js draws its code paths as ESLint does", { meta: { steps: 747 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5;\ns1_2->s1_5->final;\n*/\nwhile (a ?? b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_3[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5;\n    s1_2->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5;\ns1_2->s1_5->final;'])
  })

  it("ESLint's fixture logical--while-qq-2.js draws its code paths as ESLint does", { meta: { steps: 1051 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_7;\ns1_2->s1_7;\ns1_3->s1_7;\ns1_4->s1_7->final;\n*/\nwhile (a ?? b ?? c ?? d) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_3[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_4[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit"];\n    s1_5[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_7[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_6;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_5->s1_7;\n    s1_2->s1_7;\n    s1_3->s1_7;\n    s1_4->s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_7;\ns1_2->s1_7;\ns1_3->s1_7;\ns1_4->s1_7->final;'])
  })

  it("ESLint's fixture object-literal--conditional.js draws its code paths as ESLint does", { meta: { steps: 832 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4;\ns1_1->s1_3->s1_4->final;\n*/\n\nx = { a: b ? c : d }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (x)\\nObjectExpression:enter\\nProperty:enter\\nIdentifier (a)\\nConditionalExpression:enter\\nIdentifier\n    (b)"];\n    s1_2[label="Identifier (c)"];\n    s1_4[label="ConditionalExpression:exit\\nProperty:exit\\nObjectExpression:exit\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_4;\n    s1_1->s1_3->s1_4->final;\n}*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_4;\ns1_1->s1_3->s1_4->final;'])
  })

  it("ESLint's fixture optional-chaining--complex-1.js draws its code paths as ESLint does", { meta: { steps: 1958 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_16;\ns1_1->s1_16;\ns1_2->s1_4->s1_5->s1_16;\ns1_6->s1_8->s1_16;\ns1_9->s1_11->s1_13;\ns1_16->final;\n*/\n\nobj?.[cond ? k1 : k2]?.[k3 || k4]?.(a1 && a2, b1 ?? b2).foo(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nChainExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="ConditionalExpression:enter\\nIdentifier (cond)"];\n    s1_3[label="Identifier (k1)"];\n    s1_5[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_6[label="LogicalExpression:enter\\nIdentifier (k3)"];\n    s1_7[label="Identifier (k4)"];\n    s1_8[label="LogicalExpression:exit\\nMemberExpression:exit"];\n    s1_9[label="LogicalExpression:enter\\nIdentifier (a1)"];\n    s1_10[label="Identifier (a2)"];\n    s1_11[label="LogicalExpression:exit\\nLogicalExpression:enter\\nIdentifier (b1)"];\n    s1_12[label="Identifier (b2)"];\n    s1_13[label="LogicalExpression:exit\\nCallExpression:exit\\nIdentifier (foo)\\nMemberExpression:exit\\nIdentifier (arg)\\nCallExpression:exit"];\n    s1_16[label="ChainExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_4[label="Identifier (k2)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_16;\n    s1_1->s1_16;\n    s1_2->s1_4->s1_5->s1_16;\n    s1_6->s1_8->s1_16;\n    s1_9->s1_11->s1_13;\n    s1_16->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_16;\ns1_1->s1_16;\ns1_2->s1_4->s1_5->s1_16;\ns1_6->s1_8->s1_16;\ns1_9->s1_11->s1_13;\ns1_16->final;'])
  })

  it("ESLint's fixture optional-chaining--complex-2.js draws its code paths as ESLint does", { meta: { steps: 1958 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_16;\ns1_1->s1_16;\ns1_2->s1_4->s1_5->s1_16;\ns1_6->s1_8->s1_16;\ns1_9->s1_11->s1_13;\ns1_16->final;\n*/\n\n(obj?.[cond ? k1 : k2]?.[k3 || k4]?.(a1 && a2, b1 ?? b2)).foo(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nChainExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="ConditionalExpression:enter\\nIdentifier (cond)"];\n    s1_3[label="Identifier (k1)"];\n    s1_5[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_6[label="LogicalExpression:enter\\nIdentifier (k3)"];\n    s1_7[label="Identifier (k4)"];\n    s1_8[label="LogicalExpression:exit\\nMemberExpression:exit"];\n    s1_9[label="LogicalExpression:enter\\nIdentifier (a1)"];\n    s1_10[label="Identifier (a2)"];\n    s1_11[label="LogicalExpression:exit\\nLogicalExpression:enter\\nIdentifier (b1)"];\n    s1_12[label="Identifier (b2)"];\n    s1_13[label="LogicalExpression:exit\\nCallExpression:exit"];\n    s1_16[label="ChainExpression:exit\\nIdentifier (foo)\\nMemberExpression:exit\\nIdentifier (arg)\\nCallExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_4[label="Identifier (k2)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_16;\n    s1_1->s1_16;\n    s1_2->s1_4->s1_5->s1_16;\n    s1_6->s1_8->s1_16;\n    s1_9->s1_11->s1_13;\n    s1_16->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_16;\ns1_1->s1_16;\ns1_2->s1_4->s1_5->s1_16;\ns1_6->s1_8->s1_16;\ns1_9->s1_11->s1_13;\ns1_16->final;'])
  })

  it("ESLint's fixture optional-chaining--complex-3.js draws its code paths as ESLint does", { meta: { steps: 2005 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_10->s1_11->s1_12->s1_13->s1_14->s1_15->s1_16;\ns1_1->s1_10;\ns1_2->s1_4->s1_5->s1_10;\ns1_6->s1_8;\ns1_10->s1_16;\ns1_11->s1_13->s1_15;\ns1_16->final;\n*/\n\n(obj?.[cond ? k1 : k2]?.[k3 || k4])?.(a1 && a2, b1 ?? b2).foo(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nChainExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nCallExpression:enter\\nChainExpression:enter\\nMemberExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="ConditionalExpression:enter\\nIdentifier (cond)"];\n    s1_3[label="Identifier (k1)"];\n    s1_5[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_6[label="LogicalExpression:enter\\nIdentifier (k3)"];\n    s1_7[label="Identifier (k4)"];\n    s1_8[label="LogicalExpression:exit\\nMemberExpression:exit"];\n    s1_10[label="ChainExpression:exit"];\n    s1_11[label="LogicalExpression:enter\\nIdentifier (a1)"];\n    s1_12[label="Identifier (a2)"];\n    s1_13[label="LogicalExpression:exit\\nLogicalExpression:enter\\nIdentifier (b1)"];\n    s1_14[label="Identifier (b2)"];\n    s1_15[label="LogicalExpression:exit\\nCallExpression:exit\\nIdentifier (foo)\\nMemberExpression:exit\\nIdentifier (arg)\\nCallExpression:exit"];\n    s1_16[label="ChainExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_4[label="Identifier (k2)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_10->s1_11->s1_12->s1_13->s1_14->s1_15->s1_16;\n    s1_1->s1_10;\n    s1_2->s1_4->s1_5->s1_10;\n    s1_6->s1_8;\n    s1_10->s1_16;\n    s1_11->s1_13->s1_15;\n    s1_16->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_10->s1_11->s1_12->s1_13->s1_14->s1_15->s1_16;\ns1_1->s1_10;\ns1_2->s1_4->s1_5->s1_10;\ns1_6->s1_8;\ns1_10->s1_16;\ns1_11->s1_13->s1_15;\ns1_16->final;'])
  })

  it("ESLint's fixture optional-chaining--simple-1.js draws its code paths as ESLint does", { meta: { steps: 707 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\n\nobj?.aaa.bbb(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nChainExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="Identifier (aaa)\\nMemberExpression:exit\\nIdentifier (bbb)\\nMemberExpression:exit\\nIdentifier (arg)\\nCallExpression:exit"];\n    s1_3[label="ChainExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;'])
  })

  it("ESLint's fixture optional-chaining--simple-2.js draws its code paths as ESLint does", { meta: { steps: 587 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\n\nobj.foo?.(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nChainExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)\\nIdentifier (foo)\\nMemberExpression:exit"];\n    s1_2[label="Identifier (arg)\\nCallExpression:exit"];\n    s1_3[label="ChainExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;'])
  })

  it("ESLint's fixture optional-chaining--simple-3.js draws its code paths as ESLint does", { meta: { steps: 852 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_7;\ns1_1->s1_7;\ns1_2->s1_7;\ns1_3->s1_7->final;\n*/\n\nobj?.aaa?.bbb?.(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nChainExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="Identifier (aaa)\\nMemberExpression:exit"];\n    s1_3[label="Identifier (bbb)\\nMemberExpression:exit"];\n    s1_4[label="Identifier (arg)\\nCallExpression:exit"];\n    s1_7[label="ChainExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_7;\n    s1_1->s1_7;\n    s1_2->s1_7;\n    s1_3->s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_7;\ns1_1->s1_7;\ns1_2->s1_7;\ns1_3->s1_7->final;'])
  })

  it("ESLint's fixture optional-chaining--simple-4.js draws its code paths as ESLint does", { meta: { steps: 515 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\n\nfunc?.()(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nChainExpression:enter\\nCallExpression:enter\\nCallExpression:enter\\nIdentifier (func)\\nCallExpression:exit"];\n    s1_2[label="Identifier (arg)\\nCallExpression:exit"];\n    s1_3[label="ChainExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;'])
  })

  it("ESLint's fixture switch--cases-1.js draws its code paths as ESLint does", { meta: { steps: 2084 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\ns1_1->s1_4->s1_6->s1_7;\ns1_2->s1_13;\ns1_7->s1_13;\ns1_4->s1_7;\ns1_6->s1_9->s1_10;\ns1_9->s1_11->s1_12;\ns1_11->s1_13->final;\n*/\nswitch (a) {\n    case 0:\n        foo();\n        break;\n\n    case 1:\n    case 2:\n        bar();\n        break;\n\n    case 3:\n        hoge();\n    case 4:\n        fuga();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nLiteral (0)"];\n    s1_2[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nBreakStatement"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (hoge)"];\n    s1_12[label="ExpressionStatement\\nCallExpression\\nIdentifier (fuga)"];\n    s1_13[label="SwitchStatement:exit\\nProgram:exit"];\n    s1_4[label="SwitchCase\\nLiteral (1)"];\n    s1_6[label="SwitchCase\\nLiteral (2)"];\n    s1_9[label="SwitchCase\\nLiteral (3)"];\n    s1_11[label="SwitchCase\\nLiteral (4)"];\n    initial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\n    s1_1->s1_4->s1_6->s1_7;\n    s1_2->s1_13;\n    s1_7->s1_13;\n    s1_4->s1_7;\n    s1_6->s1_9->s1_10;\n    s1_9->s1_11->s1_12;\n    s1_11->s1_13->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\ns1_1->s1_4->s1_6->s1_7;\ns1_2->s1_13;\ns1_7->s1_13;\ns1_4->s1_7;\ns1_6->s1_9->s1_10;\ns1_9->s1_11->s1_12;\ns1_11->s1_13->final;'])
  })

  it("ESLint's fixture switch--cases-and-default-1.js draws its code paths as ESLint does", { meta: { steps: 2008 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\ns1_1->s1_4->s1_6->s1_7;\ns1_2->s1_13;\ns1_7->s1_13;\ns1_4->s1_7;\ns1_6->s1_9->s1_10;\ns1_9->s1_11->s1_12;\ns1_13->final;\n*/\n\nswitch (a) {\n    case 0:\n        foo();\n        break;\n\n    case 1:\n    case 2:\n        bar();\n        break;\n\n    case 3:\n        hoge();\n    default:\n        fuga();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nLiteral (0)"];\n    s1_2[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nBreakStatement"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (hoge)"];\n    s1_12[label="ExpressionStatement\\nCallExpression\\nIdentifier (fuga)"];\n    s1_13[label="SwitchStatement:exit\\nProgram:exit"];\n    s1_4[label="SwitchCase\\nLiteral (1)"];\n    s1_6[label="SwitchCase\\nLiteral (2)"];\n    s1_9[label="SwitchCase\\nLiteral (3)"];\n    s1_11[label="SwitchCase"];\n    initial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\n    s1_1->s1_4->s1_6->s1_7;\n    s1_2->s1_13;\n    s1_7->s1_13;\n    s1_4->s1_7;\n    s1_6->s1_9->s1_10;\n    s1_9->s1_11->s1_12;\n    s1_13->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\ns1_1->s1_4->s1_6->s1_7;\ns1_2->s1_13;\ns1_7->s1_13;\ns1_4->s1_7;\ns1_6->s1_9->s1_10;\ns1_9->s1_11->s1_12;\ns1_13->final;'])
  })

  it("ESLint's fixture switch--cases-and-default-2.js draws its code paths as ESLint does", { meta: { steps: 2020 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\ns1_1->s1_4->s1_6->s1_7;\ns1_2->s1_13;\ns1_7->s1_13;\ns1_4->s1_7;\ns1_6->s1_9->s1_11->s1_12;\ns1_11->s1_10;\ns1_13->final;\n*/\n\nswitch (a) {\n    case 0:\n        foo();\n        break;\n\n    case 1:\n    case 2:\n        bar();\n        break;\n\n    default:\n        hoge();\n    case 3:\n        fuga();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nLiteral (0)"];\n    s1_2[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nBreakStatement"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (hoge)"];\n    s1_12[label="ExpressionStatement\\nCallExpression\\nIdentifier (fuga)"];\n    s1_13[label="SwitchStatement:exit\\nProgram:exit"];\n    s1_4[label="SwitchCase\\nLiteral (1)"];\n    s1_6[label="SwitchCase\\nLiteral (2)"];\n    s1_9[label="SwitchCase"];\n    s1_11[label="SwitchCase\\nLiteral (3)"];\n    initial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\n    s1_1->s1_4->s1_6->s1_7;\n    s1_2->s1_13;\n    s1_7->s1_13;\n    s1_4->s1_7;\n    s1_6->s1_9->s1_11->s1_12;\n    s1_11->s1_10;\n    s1_13->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\ns1_1->s1_4->s1_6->s1_7;\ns1_2->s1_13;\ns1_7->s1_13;\ns1_4->s1_7;\ns1_6->s1_9->s1_11->s1_12;\ns1_11->s1_10;\ns1_13->final;'])
  })

  it("ESLint's fixture switch--cases-and-default-3.js draws its code paths as ESLint does", { meta: { steps: 1812 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_9->s1_10->s1_12->s1_13;\ns1_1->s1_4->s1_6->s1_8->s1_9;\ns1_2->s1_13;\ns1_9->s1_13;\ns1_6->s1_9;\ns1_8->s1_11->s1_12;\ns1_11->s1_9;\ns1_13->final;\n*/\n\nswitch (a) {\n    case 0:\n        foo();\n        break;\n\n    default:\n    case 1:\n    case 2:\n        bar();\n        break;\n\n    case 3:\n        fuga();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nLiteral (0)"];\n    s1_2[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_9[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nBreakStatement"];\n    s1_10[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_12[label="ExpressionStatement\\nCallExpression\\nIdentifier (fuga)"];\n    s1_13[label="SwitchStatement:exit\\nProgram:exit"];\n    s1_4[label="SwitchCase"];\n    s1_6[label="SwitchCase\\nLiteral (1)"];\n    s1_8[label="SwitchCase\\nLiteral (2)"];\n    s1_11[label="SwitchCase\\nLiteral (3)"];\n    initial->s1_1->s1_2->s1_3->s1_9->s1_10->s1_12->s1_13;\n    s1_1->s1_4->s1_6->s1_8->s1_9;\n    s1_2->s1_13;\n    s1_9->s1_13;\n    s1_6->s1_9;\n    s1_8->s1_11->s1_12;\n    s1_11->s1_9;\n    s1_13->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_9->s1_10->s1_12->s1_13;\ns1_1->s1_4->s1_6->s1_8->s1_9;\ns1_2->s1_13;\ns1_9->s1_13;\ns1_6->s1_9;\ns1_8->s1_11->s1_12;\ns1_11->s1_9;\ns1_13->final;'])
  })

  it("ESLint's fixture switch--default-only-1.js draws its code paths as ESLint does", { meta: { steps: 257 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->final;\n*/\nswitch (a) {\n    default:\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->final;'])
  })

  it("ESLint's fixture switch--default-only-2.js draws its code paths as ESLint does", { meta: { steps: 584 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4;\ns1_1->s1_4->final;\n*/\nswitch (a) {\n    default:\n        foo();\n        break;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_2[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_4[label="SwitchStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_4;\n    s1_1->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_4;\ns1_1->s1_4->final;'])
  })

  it("ESLint's fixture switch--empty.js draws its code paths as ESLint does", { meta: { steps: 201 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->final;\n*/\nswitch (a) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->final;'])
  })

  it("ESLint's fixture switch--precedence.js draws its code paths as ESLint does", { meta: { steps: 10907, stepsReason: "ESLint's fixture is copied whole for parity, and its many switches are the precedence under test" } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3->s2_9->s2_10->s2_12->s2_13->s2_15->s2_16->s2_17->s2_19->s2_20->s2_21->s2_23->s2_24->s2_25->s2_27->s2_28->s2_30->s2_31->s2_39->s2_40->s2_52->s2_53->s2_59->s2_60->s2_64->s2_65->s2_71->s2_72->s2_73->s2_75->s2_76->s2_78->s2_79->s2_81->s2_82->s2_83->s2_84->s2_85->s2_87->s2_88->s2_89->s2_90;\ns2_1->s2_4->s2_6->s2_8->s2_9;\ns2_15->s2_18->s2_19;\ns2_23->s2_26->s2_27;\ns2_81->s2_84;\ns2_4->s2_9;\ns2_6->s2_9;\ns2_8->s2_11->s2_12;\ns2_18->s2_21;\ns2_26->s2_29->s2_30;\ns2_11->s2_14->s2_15;\ns2_29->s2_32->s2_34->s2_36->s2_38->s2_39;\ns2_14->s2_22->s2_23;\ns2_32->s2_39;\ns2_34->s2_39;\ns2_36->s2_39;\ns2_38->s2_41->s2_43->s2_45->s2_47->s2_49->s2_51->s2_52;\ns2_22->s2_74->s2_75;\ns2_41->s2_52;\ns2_43->s2_52;\ns2_45->s2_52;\ns2_47->s2_52;\ns2_49->s2_52;\ns2_51->s2_54->s2_56->s2_58->s2_59;\ns2_74->s2_77->s2_78;\ns2_54->s2_59;\ns2_56->s2_59;\ns2_58->s2_61->s2_63->s2_64;\ns2_77->s2_80->s2_81;\ns2_61->s2_64;\ns2_63->s2_66->s2_68->s2_70->s2_71;\ns2_80->s2_86->s2_87;\ns2_66->s2_71;\ns2_68->s2_71;\ns2_70->s2_73;\ns2_86->s2_89;\ns2_2->final;\ns2_9->final;\ns2_12->final;\ns2_16->final;\ns2_19->final;\ns2_24->final;\ns2_27->final;\ns2_30->final;\ns2_39->final;\ns2_52->final;\ns2_59->final;\ns2_64->final;\ns2_71->final;\ns2_75->final;\ns2_78->final;\ns2_82->final;\ns2_84->final;\ns2_87->final;\ns2_89->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\nfunction precedence(node) {\n    switch (node.type) {\n        case "SequenceExpression":\n            return 0;\n\n        case "AssignmentExpression":\n        case "ArrowFunctionExpression":\n        case "YieldExpression":\n            return 1;\n\n        case "ConditionalExpression":\n            return 3;\n\n        case "LogicalExpression":\n            switch (node.operator) {\n                case "||":\n                    return 4;\n                case "&&":\n                    return 5;\n                // no default\n            }\n\n            /* falls through */\n        case "BinaryExpression":\n            switch (node.operator) {\n                case "|":\n                    return 6;\n                case "^":\n                    return 7;\n                case "&":\n                    return 8;\n                case "==":\n                case "!=":\n                case "===":\n                case "!==":\n                    return 9;\n                case "<":\n                case "<=":\n                case ">":\n                case ">=":\n                case "in":\n                case "instanceof":\n                    return 10;\n                case "<<":\n                case ">>":\n                case ">>>":\n                    return 11;\n                case "+":\n                case "-":\n                    return 12;\n                case "*":\n                case "/":\n                case "%":\n                    return 13;\n                // no default\n            }\n            /* falls through */\n        case "UnaryExpression":\n            return 14;\n        case "UpdateExpression":\n            return 15;\n        case "CallExpression":\n            // IIFE is allowed to have parens in any position (#655)\n            if (node.callee.type === "FunctionExpression") {\n                return -1;\n            }\n            return 16;\n        case "NewExpression":\n            return 17;\n        // no default\n    }\n    return 18;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionDeclaration\\nIdentifier (precedence)\\nIdentifier (node)\\nBlockStatement\\nSwitchStatement\\nMemberExpression\\nIdentifier (node)\\nIdentifier (type)\\nSwitchCase\\nLiteral (SequenceExpression)"];\n    s2_2[label="ReturnStatement\\nLiteral (0)"];\n    s2_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_9[label="ReturnStatement\\nLiteral (1)"];\n    s2_10[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_12[label="ReturnStatement\\nLiteral (3)"];\n    s2_13[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_15[label="SwitchStatement\\nMemberExpression\\nIdentifier (node)\\nIdentifier (operator)\\nSwitchCase\\nLiteral (||)"];\n    s2_16[label="ReturnStatement\\nLiteral (4)"];\n    s2_17[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_19[label="ReturnStatement\\nLiteral (5)"];\n    s2_20[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_21[label="SwitchStatement:exit\\nSwitchCase:exit"];\n    s2_23[label="SwitchStatement\\nMemberExpression\\nIdentifier (node)\\nIdentifier (operator)\\nSwitchCase\\nLiteral (|)"];\n    s2_24[label="ReturnStatement\\nLiteral (6)"];\n    s2_25[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_27[label="ReturnStatement\\nLiteral (7)"];\n    s2_28[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_30[label="ReturnStatement\\nLiteral (8)"];\n    s2_31[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_39[label="ReturnStatement\\nLiteral (9)"];\n    s2_40[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_52[label="ReturnStatement\\nLiteral (10)"];\n    s2_53[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_59[label="ReturnStatement\\nLiteral (11)"];\n    s2_60[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_64[label="ReturnStatement\\nLiteral (12)"];\n    s2_65[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_71[label="ReturnStatement\\nLiteral (13)"];\n    s2_72[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_73[label="SwitchStatement:exit\\nSwitchCase:exit"];\n    s2_75[label="ReturnStatement\\nLiteral (14)"];\n    s2_76[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_78[label="ReturnStatement\\nLiteral (15)"];\n    s2_79[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_81[label="IfStatement\\nBinaryExpression\\nMemberExpression\\nMemberExpression\\nIdentifier (node)\\nIdentifier (callee)\\nIdentifier (type)\\nLiteral (FunctionExpression)"];\n    s2_82[label="BlockStatement\\nReturnStatement\\nUnaryExpression\\nLiteral (1)"];\n    s2_83[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s2_84[label="ReturnStatement\\nLiteral (16)"];\n    s2_85[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_87[label="ReturnStatement\\nLiteral (17)"];\n    s2_88[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_89[label="ReturnStatement\\nLiteral (18)"];\n    s2_90[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit\\nFunctionDeclaration:exit"];\n    s2_4[label="SwitchCase\\nLiteral (AssignmentExpression)"];\n    s2_6[label="SwitchCase\\nLiteral (ArrowFunctionExpression)"];\n    s2_8[label="SwitchCase\\nLiteral (YieldExpression)"];\n    s2_18[label="SwitchCase\\nLiteral (&&)"];\n    s2_26[label="SwitchCase\\nLiteral (^)"];\n    s2_11[label="SwitchCase\\nLiteral (ConditionalExpression)"];\n    s2_29[label="SwitchCase\\nLiteral (&)"];\n    s2_14[label="SwitchCase\\nLiteral (LogicalExpression)"];\n    s2_32[label="SwitchCase\\nLiteral (==)"];\n    s2_34[label="SwitchCase\\nLiteral (!=)"];\n    s2_36[label="SwitchCase\\nLiteral (===)"];\n    s2_38[label="SwitchCase\\nLiteral (!==)"];\n    s2_22[label="SwitchCase\\nLiteral (BinaryExpression)"];\n    s2_41[label="SwitchCase\\nLiteral (<)"];\n    s2_43[label="SwitchCase\\nLiteral (<=)"];\n    s2_45[label="SwitchCase\\nLiteral (>)"];\n    s2_47[label="SwitchCase\\nLiteral (>=)"];\n    s2_49[label="SwitchCase\\nLiteral (in)"];\n    s2_51[label="SwitchCase\\nLiteral (instanceof)"];\n    s2_74[label="SwitchCase\\nLiteral (UnaryExpression)"];\n    s2_54[label="SwitchCase\\nLiteral (<<)"];\n    s2_56[label="SwitchCase\\nLiteral (>>)"];\n    s2_58[label="SwitchCase\\nLiteral (>>>)"];\n    s2_77[label="SwitchCase\\nLiteral (UpdateExpression)"];\n    s2_61[label="SwitchCase\\nLiteral (+)"];\n    s2_63[label="SwitchCase\\nLiteral (-)"];\n    s2_80[label="SwitchCase\\nLiteral (CallExpression)"];\n    s2_66[label="SwitchCase\\nLiteral (*)"];\n    s2_68[label="SwitchCase\\nLiteral (/)"];\n    s2_70[label="SwitchCase\\nLiteral (%)"];\n    s2_86[label="SwitchCase\\nLiteral (NewExpression)"];\n    initial->s2_1->s2_2->s2_3->s2_9->s2_10->s2_12->s2_13->s2_15->s2_16->s2_17->s2_19->s2_20->s2_21->s2_23->s2_24->s2_25->s2_27->s2_28->s2_30->s2_31->s2_39->s2_40->s2_52->s2_53->s2_59->s2_60->s2_64->s2_65->s2_71->s2_72->s2_73->s2_75->s2_76->s2_78->s2_79->s2_81->s2_82->s2_83->s2_84->s2_85->s2_87->s2_88->s2_89->s2_90;\n    s2_1->s2_4->s2_6->s2_8->s2_9;\n    s2_15->s2_18->s2_19;\n    s2_23->s2_26->s2_27;\n    s2_81->s2_84;\n    s2_4->s2_9;\n    s2_6->s2_9;\n    s2_8->s2_11->s2_12;\n    s2_18->s2_21;\n    s2_26->s2_29->s2_30;\n    s2_11->s2_14->s2_15;\n    s2_29->s2_32->s2_34->s2_36->s2_38->s2_39;\n    s2_14->s2_22->s2_23;\n    s2_32->s2_39;\n    s2_34->s2_39;\n    s2_36->s2_39;\n    s2_38->s2_41->s2_43->s2_45->s2_47->s2_49->s2_51->s2_52;\n    s2_22->s2_74->s2_75;\n    s2_41->s2_52;\n    s2_43->s2_52;\n    s2_45->s2_52;\n    s2_47->s2_52;\n    s2_49->s2_52;\n    s2_51->s2_54->s2_56->s2_58->s2_59;\n    s2_74->s2_77->s2_78;\n    s2_54->s2_59;\n    s2_56->s2_59;\n    s2_58->s2_61->s2_63->s2_64;\n    s2_77->s2_80->s2_81;\n    s2_61->s2_64;\n    s2_63->s2_66->s2_68->s2_70->s2_71;\n    s2_80->s2_86->s2_87;\n    s2_66->s2_71;\n    s2_68->s2_71;\n    s2_70->s2_73;\n    s2_86->s2_89;\n    s2_2->final;\n    s2_9->final;\n    s2_12->final;\n    s2_16->final;\n    s2_19->final;\n    s2_24->final;\n    s2_27->final;\n    s2_30->final;\n    s2_39->final;\n    s2_52->final;\n    s2_59->final;\n    s2_64->final;\n    s2_71->final;\n    s2_75->final;\n    s2_78->final;\n    s2_82->final;\n    s2_84->final;\n    s2_87->final;\n    s2_89->final;\n}\n*/\n',
      ),
    ).toEqual([
      'initial->s2_1->s2_2->s2_3->s2_9->s2_10->s2_12->s2_13->s2_15->s2_16->s2_17->s2_19->s2_20->s2_21->s2_23->s2_24->s2_25->s2_27->s2_28->s2_30->s2_31->s2_39->s2_40->s2_52->s2_53->s2_59->s2_60->s2_64->s2_65->s2_71->s2_72->s2_73->s2_75->s2_76->s2_78->s2_79->s2_81->s2_82->s2_83->s2_84->s2_85->s2_87->s2_88->s2_89->s2_90;\ns2_1->s2_4->s2_6->s2_8->s2_9;\ns2_15->s2_18->s2_19;\ns2_23->s2_26->s2_27;\ns2_81->s2_84;\ns2_4->s2_9;\ns2_6->s2_9;\ns2_8->s2_11->s2_12;\ns2_18->s2_21;\ns2_26->s2_29->s2_30;\ns2_11->s2_14->s2_15;\ns2_29->s2_32->s2_34->s2_36->s2_38->s2_39;\ns2_14->s2_22->s2_23;\ns2_32->s2_39;\ns2_34->s2_39;\ns2_36->s2_39;\ns2_38->s2_41->s2_43->s2_45->s2_47->s2_49->s2_51->s2_52;\ns2_22->s2_74->s2_75;\ns2_41->s2_52;\ns2_43->s2_52;\ns2_45->s2_52;\ns2_47->s2_52;\ns2_49->s2_52;\ns2_51->s2_54->s2_56->s2_58->s2_59;\ns2_74->s2_77->s2_78;\ns2_54->s2_59;\ns2_56->s2_59;\ns2_58->s2_61->s2_63->s2_64;\ns2_77->s2_80->s2_81;\ns2_61->s2_64;\ns2_63->s2_66->s2_68->s2_70->s2_71;\ns2_80->s2_86->s2_87;\ns2_66->s2_71;\ns2_68->s2_71;\ns2_70->s2_73;\ns2_86->s2_89;\ns2_2->final;\ns2_9->final;\ns2_12->final;\ns2_16->final;\ns2_19->final;\ns2_24->final;\ns2_27->final;\ns2_30->final;\ns2_39->final;\ns2_52->final;\ns2_59->final;\ns2_64->final;\ns2_71->final;\ns2_75->final;\ns2_78->final;\ns2_82->final;\ns2_84->final;\ns2_87->final;\ns2_89->final;',
      'initial->s1_1->final;',
    ])
  })

  it("ESLint's fixture switch--single-case-1.js draws its code paths as ESLint does", { meta: { steps: 378 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->final;\n*/\nswitch (a) {\n    case 0:\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nLiteral (0)"];\n    s1_3[label="SwitchStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->final;'])
  })

  it("ESLint's fixture switch--single-case-2.js draws its code paths as ESLint does", { meta: { steps: 682 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\nswitch (a) {\n    case 0:\n        foo();\n        break;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nLiteral (0)"];\n    s1_2[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_4[label="SwitchStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture try--generator-yield-finally-1.js draws its code paths as ESLint does", { meta: { steps: 1832 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3->s2_4->s2_6;\ns2_1->s2_3;\ns2_2->s2_6;\ns2_3->s2_7;\ns2_4->s2_7;\ns2_1->s2_7->final;\ns2_6->final;\ns2_7->thrown;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\nfunction* generator() {\n    try {\n        yield 1;\n        foo();\n    } catch (err) {\n        bar(err);\n    } finally {\n        baz();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s2_1[label="FunctionDeclaration:enter\\nIdentifier (generator)\\nBlockStatement:enter\\nTryStatement:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nYieldExpression:enter\\nLiteral (1)"];\n    s2_2[label="YieldExpression:exit\\nExpressionStatement:exit\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s2_3[label="CatchClause:enter\\nIdentifier (err)\\nBlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)\\nIdentifier (err)"];\n    s2_4[label="CallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nCatchClause:exit"];\n    s2_6[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (baz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nTryStatement:exit\\nBlockStatement:exit\\nFunctionDeclaration:exit"];\n    s2_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (baz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s2_1->s2_2->s2_3->s2_4->s2_6;\n    s2_1->s2_3;\n    s2_2->s2_6;\n    s2_3->s2_7;\n    s2_4->s2_7;\n    s2_1->s2_7->final;\n    s2_6->final;\n    s2_7->thrown;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nFunctionDeclaration\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_6;\ns2_1->s2_3;\ns2_2->s2_6;\ns2_3->s2_7;\ns2_4->s2_7;\ns2_1->s2_7->final;\ns2_6->final;\ns2_7->thrown;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture try--try-catch-1.js draws its code paths as ESLint does", { meta: { steps: 924 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;\n*/\n\ntry {\n    foo();\n} catch (err) {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_2[label="CallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause\\nIdentifier (err)\\nBlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    s1_4[label="TryStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;'])
  })

  it("ESLint's fixture try--try-catch-2.js draws its code paths as ESLint does", { meta: { steps: 892 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_3;\ns1_2->s1_5->final;\ns1_3->thrown;\n*/\n\ntry {\n    foo();\n} catch (err) {\n    throw err;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_2[label="CallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause\\nIdentifier (err)\\nBlockStatement\\nThrowStatement\\nIdentifier (err)"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_5[label="TryStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5;\n    s1_1->s1_3;\n    s1_2->s1_5->final;\n    s1_3->thrown;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_3;\ns1_2->s1_5->final;\ns1_3->thrown;'])
  })

  it("ESLint's fixture try--try-catch-4.js draws its code paths as ESLint does", { meta: { steps: 1725 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12;\ns1_1->s1_5;\ns1_3->s1_6;\ns1_5->s1_9;\ns1_6->s1_10;\ns1_7->s1_10;\ns1_9->s1_12;\ns1_1->s1_6;\ns1_12->final;\ns1_10->thrown;\n*/\n\ntry {\n    try {\n        if (a) {\n            throw err;\n        }\n    } catch (err) {\n        throw err;\n    }\n} catch (err) {\n    throw err;\n}\n\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nTryStatement\\nBlockStatement\\nIfStatement\\nIdentifier (a)"];\n    s1_3[label="BlockStatement\\nThrowStatement\\nIdentifier (err)"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_5[label="IfStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="CatchClause\\nIdentifier (err)\\nBlockStatement\\nThrowStatement\\nIdentifier (err)"];\n    s1_7[label="ThrowStatement:exit"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_9[label="TryStatement:exit\\nBlockStatement:exit"];\n    s1_10[label="CatchClause\\nIdentifier (err)\\nBlockStatement\\nThrowStatement\\nIdentifier (err)"];\n    s1_11[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_12[label="TryStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12;\n    s1_1->s1_5;\n    s1_3->s1_6;\n    s1_5->s1_9;\n    s1_6->s1_10;\n    s1_7->s1_10;\n    s1_9->s1_12;\n    s1_1->s1_6;\n    s1_12->final;\n    s1_10->thrown;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12;\ns1_1->s1_5;\ns1_3->s1_6;\ns1_5->s1_9;\ns1_6->s1_10;\ns1_7->s1_10;\ns1_9->s1_12;\ns1_1->s1_6;\ns1_12->final;\ns1_10->thrown;'])
  })

  it("ESLint's fixture try--try-catch-finally-1.js draws its code paths as ESLint does", { meta: { steps: 1502 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;\n*/\n\ntry {\n    foo();\n} catch (err) {\n    bar();\n} finally {\n    baz();\n}\n\nlast();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program:enter\\nTryStatement:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)"];\n    s1_2[label="CallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause:enter\\nIdentifier (err)\\nBlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)"];\n    s1_4[label="CallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_6[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (baz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nTryStatement:exit\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (last)\\nCallExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (baz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_6;\n    s1_3->s1_7;\n    s1_4->s1_7;\n    s1_6->final;\n    s1_7->thrown;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;'])
  })

  it("ESLint's fixture try--try-finally-1.js draws its code paths as ESLint does", { meta: { steps: 992 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_4;\ns1_2->s1_4;\ns1_3->final;\ns1_4->thrown;\n*/\n\ntry {\n    foo();\n} finally {\n    bar();\n}\n\nlast();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_2[label="CallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nExpressionStatement\\nCallExpression\\nIdentifier (last)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_4;\n    s1_2->s1_4;\n    s1_3->final;\n    s1_4->thrown;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3;\ns1_1->s1_4;\ns1_2->s1_4;\ns1_3->final;\ns1_4->thrown;'])
  })

  it("ESLint's fixture try--try-finally-3.js draws its code paths as ESLint does", { meta: { steps: 963 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->thrown;\n*/\n\ntry {\n    throw err;\n} finally {\n    bar();\n}\n\nlast();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nThrowStatement\\nIdentifier (err)"];\n    s1_2[label="ThrowStatement:exit"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nExpressionStatement\\nCallExpression\\nIdentifier (last)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5->thrown;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->thrown;'])
  })

  it("ESLint's fixture try--try-with-for-inof-1.js draws its code paths as ESLint does", { meta: { steps: 1070 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_5->s1_2;\ns1_3->s1_6->s1_7->s1_8;\ns1_5->s1_6;\ns1_3->s1_7;\ns1_6->s1_8->final;\n*/\n\ntry {\n    for (let x of xs) {\n    }\n} catch (err) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nForOfStatement"];\n    s1_3[label="Identifier (xs)\\nIdentifier:exit (xs)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (x)\\nIdentifier:exit (x)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_5[label="BlockStatement\\nBlockStatement:exit"];\n    s1_6[label="ForOfStatement:exit\\nBlockStatement:exit"];\n    s1_7[label="CatchClause\\nIdentifier (err)\\nBlockStatement\\nIdentifier:exit (err)\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_8[label="TryStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_5->s1_2;\n    s1_3->s1_6->s1_7->s1_8;\n    s1_5->s1_6;\n    s1_3->s1_7;\n    s1_6->s1_8->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_2->s1_5->s1_2;\ns1_3->s1_6->s1_7->s1_8;\ns1_5->s1_6;\ns1_3->s1_7;\ns1_6->s1_8->final;'])
  })

  it("ESLint's fixture try--try-with-for-inof-2.js draws its code paths as ESLint does", { meta: { steps: 1205 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_3->s1_4->s1_2->s1_5->s1_2;\ns1_3->s1_7->s1_8;\ns1_4->s1_6->s1_7;\ns1_5->s1_6->s1_8->final;\n*/\n\ntry {\n    for (let x of obj.xs) {\n    }\n} catch (err) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nForOfStatement"];\n    s1_3[label="MemberExpression\\nIdentifier (obj)\\nIdentifier:exit (obj)"];\n    s1_4[label="Identifier (xs)\\nIdentifier:exit (xs)\\nMemberExpression:exit"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (x)\\nIdentifier:exit (x)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_5[label="BlockStatement\\nBlockStatement:exit"];\n    s1_7[label="CatchClause\\nIdentifier (err)\\nBlockStatement\\nIdentifier:exit (err)\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_8[label="TryStatement:exit\\nProgram:exit"];\n    s1_6[label="ForOfStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_4->s1_2->s1_5->s1_2;\n    s1_3->s1_7->s1_8;\n    s1_4->s1_6->s1_7;\n    s1_5->s1_6->s1_8->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_3->s1_4->s1_2->s1_5->s1_2;\ns1_3->s1_7->s1_8;\ns1_4->s1_6->s1_7;\ns1_5->s1_6->s1_8->final;'])
  })

  it("ESLint's fixture try-catch-finally-identifier-reference.js draws its code paths as ESLint does", { meta: { steps: 1812 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;\n*/\n\nlet foo;\n\ntry {\n    foo = "Hello";\n} catch (err) {\n    foo = "World";\n} finally {\n\tconsole.log("Done");\n}\n\n/*DOT\n    digraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program:enter\\nVariableDeclaration:enter\\nVariableDeclarator:enter\\nIdentifier (foo)\\nVariableDeclarator:exit\\nVariableDeclaration:exit\\nTryStatement:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (foo)"];\n    s1_2[label="Literal (Hello)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause:enter\\nIdentifier (err)\\nBlockStatement:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (foo)"];\n    s1_4[label="Literal (World)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_6[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nTryStatement:exit\\nProgram:exit"];\n    s1_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_6;\n    s1_3->s1_7;\n    s1_4->s1_7;\n    s1_6->final;\n    s1_7->thrown;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;'])
  })

  it("ESLint's fixture try-catch-finally-import-expression.js draws its code paths as ESLint does", { meta: { steps: 1662 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;\n*/\n\ntry {\n    await import("./foo.js");\n} catch (err) {\n    await import("./bar.js");\n} finally {\n\tconsole.log("Done");\n}\n\n/*DOT\n    digraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program:enter\\nTryStatement:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nAwaitExpression:enter\\nImportExpression:enter\\nLiteral (./foo.js)"];\n    s1_2[label="ImportExpression:exit\\nAwaitExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause:enter\\nIdentifier (err)\\nBlockStatement:enter\\nExpressionStatement:enter\\nAwaitExpression:enter\\nImportExpression:enter\\nLiteral (./bar.js)"];\n    s1_4[label="ImportExpression:exit\\nAwaitExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_6[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nTryStatement:exit\\nProgram:exit"];\n    s1_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_6;\n    s1_3->s1_7;\n    s1_4->s1_7;\n    s1_6->final;\n    s1_7->thrown;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;'])
  })

  it("ESLint's fixture try-catch-finally-member-expression.js draws its code paths as ESLint does", { meta: { steps: 1640 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;\n*/\n\ntry {\n    obj.foo;\n} catch (err) {\n    obj.bar;\n} finally {\n\tconsole.log("Done");\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program:enter\\nTryStatement:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="Identifier (foo)\\nMemberExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause:enter\\nIdentifier (err)\\nBlockStatement:enter\\nExpressionStatement:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_4[label="Identifier (bar)\\nMemberExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_6[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nTryStatement:exit\\nProgram:exit"];\n    s1_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_6;\n    s1_3->s1_7;\n    s1_4->s1_7;\n    s1_6->final;\n    s1_7->thrown;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;'])
  })

  it("ESLint's fixture try-catch-finally-new-expression.js draws its code paths as ESLint does", { meta: { steps: 1536 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;\n*/\n\ntry {\n    new Foo();\n} catch (err) {\n\tnew Bar();\n} finally {\n\tconsole.log("Done");\n}\n\n/*DOT\n    digraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program:enter\\nTryStatement:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nNewExpression:enter\\nIdentifier (Foo)"];\n    s1_2[label="NewExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause:enter\\nIdentifier (err)\\nBlockStatement:enter\\nExpressionStatement:enter\\nNewExpression:enter\\nIdentifier (Bar)"];\n    s1_4[label="NewExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_6[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nTryStatement:exit\\nProgram:exit"];\n    s1_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_6;\n    s1_3->s1_7;\n    s1_4->s1_7;\n    s1_6->final;\n    s1_7->thrown;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;'])
  })

  it("ESLint's fixture unreachable-controls.js draws its code paths as ESLint does", { meta: { steps: 1100 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3->s2_4->s2_3;\ns2_4->s2_5;\ns2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nfunction foo() {\n    return;\n\n    // Unreachable control statements.\n    return;\n    throw new Error();\n    while (true) {\n        continue;\n        break;\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionDeclaration\\nIdentifier (foo)\\nBlockStatement\\nReturnStatement"];\n    s2_2[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nReturnStatement\\nThrowStatement\\nNewExpression\\nIdentifier (Error)\\nWhileStatement"];\n    s2_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nLiteral (true)"];\n    s2_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement\\nContinueStatement\\nBreakStatement"];\n    s2_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nWhileStatement:exit\\nBlockStatement:exit\\nFunctionDeclaration:exit"];\n    initial->s2_1->s2_2->s2_3->s2_4->s2_3;\n    s2_4->s2_5;\n    s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nFunctionDeclaration"];\n    initial->s1_1->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_3;\ns2_4->s2_5;\ns2_1->final;', 'initial->s1_1->final;'])
  })

  it("ESLint's fixture while--break-always.js draws its code paths as ESLint does", { meta: { steps: 689 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;\n*/\nwhile (a) {\n    foo();\n    break;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;'])
  })

  it("ESLint's fixture while--break-label.js draws its code paths as ESLint does", { meta: { steps: 2020 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_4;\ns1_2->s1_13;\ns1_4->s1_12->s1_2;\ns1_5->s1_8;\ns1_6->s1_13;\ns1_8->s1_11;\ns1_9->s1_12;\ns1_13->final;\n*/\nA: while (a) {\n    B: while (b) {\n        if (c) {\n            break A;\n        }\n        if (d) {\n            break B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nWhileStatement"];\n    s1_4[label="Identifier (b)"];\n    s1_5[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_6[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_7[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_8[label="IfStatement\\nIdentifier (d)"];\n    s1_9[label="BlockStatement\\nBreakStatement\\nIdentifier (B)"];\n    s1_10[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_11[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_13[label="WhileStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_12[label="WhileStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_4;\n    s1_2->s1_13;\n    s1_4->s1_12->s1_2;\n    s1_5->s1_8;\n    s1_6->s1_13;\n    s1_8->s1_11;\n    s1_9->s1_12;\n    s1_13->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_4;\ns1_2->s1_13;\ns1_4->s1_12->s1_2;\ns1_5->s1_8;\ns1_6->s1_13;\ns1_8->s1_11;\ns1_9->s1_12;\ns1_13->final;'])
  })

  it("ESLint's fixture while--break-nest-2.js draws its code paths as ESLint does", { meta: { steps: 1806 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_2->s1_11;\ns1_3->s1_6;\ns1_4->s1_11;\ns1_6->s1_9;\ns1_7->s1_10;\ns1_11->final;\n*/\nwhile (a) {\n    A: {\n        if (b) {\n            break;\n        }\n        if (c) {\n            break A;\n        }\n        foo();\n    }\n}\n\nbar();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nLabeledStatement\\nIdentifier (A)\\nBlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="IfStatement\\nIdentifier (c)"];\n    s1_7[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_9[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_10[label="LabeledStatement:exit\\nBlockStatement:exit"];\n    s1_11[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_2->s1_11;\n    s1_3->s1_6;\n    s1_4->s1_11;\n    s1_6->s1_9;\n    s1_7->s1_10;\n    s1_11->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_2->s1_11;\ns1_3->s1_6;\ns1_4->s1_11;\ns1_6->s1_9;\ns1_7->s1_10;\ns1_11->final;'])
  })

  it("ESLint's fixture while--break-nest.js draws its code paths as ESLint does", { meta: { steps: 1254 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_4;\ns1_2->s1_10;\ns1_4->s1_9->s1_2;\ns1_5->s1_8;\ns1_6->s1_9;\ns1_10->final;\n*/\nwhile (a) {\n    while (b) {\n        if (c) {\n            break;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nWhileStatement"];\n    s1_4[label="Identifier (b)"];\n    s1_5[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_6[label="BlockStatement\\nBreakStatement"];\n    s1_7[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_8[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_10[label="WhileStatement:exit\\nProgram:exit"];\n    s1_9[label="WhileStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_4;\n    s1_2->s1_10;\n    s1_4->s1_9->s1_2;\n    s1_5->s1_8;\n    s1_6->s1_9;\n    s1_10->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_4;\ns1_2->s1_10;\ns1_4->s1_9->s1_2;\ns1_5->s1_8;\ns1_6->s1_9;\ns1_10->final;'])
  })

  it("ESLint's fixture while--break-simple.js draws its code paths as ESLint does", { meta: { steps: 939 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\ns1_3->s1_6;\ns1_4->s1_7->final;\n*/\nwhile (a) {\n    if (b) {\n        break;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\n    s1_3->s1_6;\n    s1_4->s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\ns1_3->s1_6;\ns1_4->s1_7->final;'])
  })

  it("ESLint's fixture while--continue-always.js draws its code paths as ESLint does", { meta: { steps: 696 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_5;\ns1_3->s1_4->s1_2;\ns1_5->final;\n*/\nwhile (a) {\n    foo();\n    continue;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nContinueStatement"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_5;\n    s1_3->s1_4->s1_2;\n    s1_5->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_2->s1_5;\ns1_3->s1_4->s1_2;\ns1_5->final;'])
  })

  it("ESLint's fixture while--continue-label.js draws its code paths as ESLint does", { meta: { steps: 2039 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_13;\ns1_4->s1_12->s1_2;\ns1_5->s1_8->s1_9->s1_4;\ns1_6->s1_7->s1_8->s1_11->s1_4;\ns1_9->s1_10->s1_11;\ns1_13->final;\n*/\nA: while (a) {\n    B: while (b) {\n        if (c) {\n            continue A;\n        }\n        if (d) {\n            continue B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nWhileStatement"];\n    s1_4[label="Identifier (b)"];\n    s1_5[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_6[label="BlockStatement\\nContinueStatement\\nIdentifier (A)"];\n    s1_13[label="WhileStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_12[label="WhileStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    s1_8[label="IfStatement\\nIdentifier (d)"];\n    s1_9[label="BlockStatement\\nContinueStatement\\nIdentifier (B)"];\n    s1_7[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_11[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_10[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_13;\n    s1_4->s1_12->s1_2;\n    s1_5->s1_8->s1_9->s1_4;\n    s1_6->s1_7->s1_8->s1_11->s1_4;\n    s1_9->s1_10->s1_11;\n    s1_13->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_13;\ns1_4->s1_12->s1_2;\ns1_5->s1_8->s1_9->s1_4;\ns1_6->s1_7->s1_8->s1_11->s1_4;\ns1_9->s1_10->s1_11;\ns1_13->final;'])
  })

  it("ESLint's fixture while--continue-nest.js draws its code paths as ESLint does", { meta: { steps: 1261 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_4;\ns1_2->s1_10;\ns1_4->s1_9->s1_2;\ns1_5->s1_8->s1_4;\ns1_6->s1_7->s1_8;\ns1_10->final;\n*/\nwhile (a) {\n    while (b) {\n        if (c) {\n            continue;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nWhileStatement"];\n    s1_4[label="Identifier (b)"];\n    s1_5[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_6[label="BlockStatement\\nContinueStatement"];\n    s1_10[label="WhileStatement:exit\\nProgram:exit"];\n    s1_9[label="WhileStatement:exit\\nBlockStatement:exit"];\n    s1_8[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_4;\n    s1_2->s1_10;\n    s1_4->s1_9->s1_2;\n    s1_5->s1_8->s1_4;\n    s1_6->s1_7->s1_8;\n    s1_10->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_4;\ns1_2->s1_10;\ns1_4->s1_9->s1_2;\ns1_5->s1_8->s1_4;\ns1_6->s1_7->s1_8;\ns1_10->final;'])
  })

  it("ESLint's fixture while--continue-simple.js draws its code paths as ESLint does", { meta: { steps: 946 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_7;\ns1_3->s1_6->s1_2;\ns1_4->s1_5->s1_6;\ns1_7->final;\n*/\nwhile (a) {\n    if (b) {\n        continue;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nContinueStatement"];\n    s1_7[label="WhileStatement:exit\\nProgram:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_7;\n    s1_3->s1_6->s1_2;\n    s1_4->s1_5->s1_6;\n    s1_7->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_7;\ns1_3->s1_6->s1_2;\ns1_4->s1_5->s1_6;\ns1_7->final;'])
  })

  it("ESLint's fixture while--direct-nest.js draws its code paths as ESLint does", { meta: { steps: 707 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_4;\ns1_2->s1_7;\ns1_4->s1_6->s1_2;\ns1_7->final;\n*/\nwhile (a)\n    while (b)\n        foo\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)\\nIdentifier:exit (a)"];\n    s1_3[label="WhileStatement"];\n    s1_4[label="Identifier (b)\\nIdentifier:exit (b)"];\n    s1_5[label="ExpressionStatement\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nExpressionStatement:exit"];\n    s1_7[label="WhileStatement:exit\\nProgram:exit"];\n    s1_6[label="WhileStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_4;\n    s1_2->s1_7;\n    s1_4->s1_6->s1_2;\n    s1_7->final;\n} \n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_4;\ns1_2->s1_7;\ns1_4->s1_6->s1_2;\ns1_7->final;'])
  })

  it("ESLint's fixture while--empty.js draws its code paths as ESLint does", { meta: { steps: 386 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_4->final;\n*/\nwhile (a) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement"];\n    s1_4[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_2->s1_4->final;'])
  })

  it("ESLint's fixture while--simple.js draws its code paths as ESLint does", { meta: { steps: 592 } }, () => {
    expect(
      arrowsOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_4->final;\n*/\nwhile (a) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_4->final;\n}\n*/\n',
      ),
    ).toEqual(['initial->s1_1->s1_2->s1_3->s1_2->s1_4->final;'])
  })
})

describe('throwing identifiers', () => {
  it('draws a label inside a try as ESLint does', { meta: { steps: 1083 } }, () => {
    expect(arrowsOf('function f() { try { a: b() } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4;\ns2_1->s2_3;\ns2_2->s2_4->final;', 'initial->s1_1->final;'])
  })

  it('draws the label a break names inside a try as ESLint does', { meta: { steps: 1316 } }, () => {
    expect(arrowsOf('function f() { a: while (c) { try { break a } catch (e) {} } }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_5->s2_6->s2_2->s2_7;\ns2_3->s2_7;\ns2_4->s2_6;\ns2_7->final;', 'initial->s1_1->final;'])
  })

  it('draws the label a continue names inside a try as ESLint does', { meta: { steps: 1326 } }, () => {
    expect(arrowsOf('function f() { a: while (c) { try { continue a } catch (e) {} } }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_2->s2_7;\ns2_3->s2_4->s2_5->s2_6->s2_2;\ns2_4->s2_6;\ns2_7->final;', 'initial->s1_1->final;'])
  })

  it('draws an array pattern inside a try as ESLint does', { meta: { steps: 1279 } }, () => {
    expect(arrowsOf('function f() { let x; try { [x] = y } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4;\ns2_1->s2_3;\ns2_2->s2_4->final;', 'initial->s1_1->final;'])
  })

  it('draws a rest element inside a try as ESLint does', { meta: { steps: 1355 } }, () => {
    expect(arrowsOf('function f() { let x; try { [...x] = y } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4;\ns2_1->s2_3;\ns2_2->s2_4->final;', 'initial->s1_1->final;'])
  })

  it('draws a catch parameter inside a try as ESLint does', { meta: { steps: 1334 } }, () => {
    expect(arrowsOf('function f() { try { try { g() } catch (e) {} } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_5->s2_6;\ns2_1->s2_3;\ns2_2->s2_4->s2_6->final;', 'initial->s1_1->final;'])
  })

  it('draws the name of a function declaration inside a try as ESLint does', { meta: { steps: 922 } }, () => {
    expect(arrowsOf('function f() { try { function g() {} } catch (e) {} }')).toEqual(['initial->s3_1->final;', 'initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws the name of a function expression inside a try as ESLint does', { meta: { steps: 999 } }, () => {
    expect(arrowsOf('function f() { try { (function g() {}) } catch (e) {} }')).toEqual(['initial->s3_1->final;', 'initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws the name of a class declaration inside a try as ESLint does', { meta: { steps: 917 } }, () => {
    expect(arrowsOf('function f() { try { class C {} } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws the name of a class expression inside a try as ESLint does', { meta: { steps: 993 } }, () => {
    expect(arrowsOf('function f() { try { (class C {}) } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a declared name inside a try as ESLint does', { meta: { steps: 994 } }, () => {
    expect(arrowsOf('function f() { try { const x = 1 } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a property key inside a try as ESLint does', { meta: { steps: 1073 } }, () => {
    expect(arrowsOf('function f() { try { ({ k: 1 }) } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a computed property key inside a try as ESLint does', { meta: { steps: 1109 } }, () => {
    expect(arrowsOf('function f() { try { ({ [k]: 1 }) } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4;\ns2_1->s2_3;\ns2_2->s2_4->final;', 'initial->s1_1->final;'])
  })

  it('draws a shorthand property inside a try as ESLint does', { meta: { steps: 1118 } }, () => {
    expect(arrowsOf('function f() { try { ({ k }) } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4;\ns2_1->s2_3;\ns2_2->s2_4->final;', 'initial->s1_1->final;'])
  })

  it('draws a class field key inside a try as ESLint does', { meta: { steps: 1171 } }, () => {
    expect(arrowsOf('function f() { try { (class { k = 1 }) } catch (e) {} }')).toEqual(['initial->s3_1->final;', 'initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a method key inside a try as ESLint does', { meta: { steps: 1223 } }, () => {
    expect(arrowsOf('function f() { try { (class { m() {} }) } catch (e) {} }')).toEqual(['initial->s3_1->final;', 'initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a default value inside a try as ESLint does', { meta: { steps: 1479 } }, () => {
    expect(arrowsOf('function f() { try { const { k = 1 } = o } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_5->s2_6;\ns2_1->s2_5;\ns2_2->s2_4->s2_6->final;', 'initial->s1_1->final;'])
  })

  it('draws a plain read inside a try as ESLint does', { meta: { steps: 884 } }, () => {
    expect(arrowsOf('function f() { try { x } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4;\ns2_1->s2_3;\ns2_2->s2_4->final;', 'initial->s1_1->final;'])
  })

  it('draws a label alone inside a try as ESLint does', { meta: { steps: 916 } }, () => {
    expect(arrowsOf('function f() { try { a: ; } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws an array pattern of literals inside a try as ESLint does', { meta: { steps: 1315 } }, () => {
    expect(arrowsOf('function f() { let x; try { [x] = [1] } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a rest element of literals inside a try as ESLint does', { meta: { steps: 1391 } }, () => {
    expect(arrowsOf('function f() { let x; try { [...x] = [1] } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a catch parameter alone inside a try as ESLint does', { meta: { steps: 1092 } }, () => {
    expect(arrowsOf('function f() { try { try {} catch (e) {} } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_5;\ns2_1->s2_3->s2_5->final;', 'initial->s1_1->final;'])
  })

  it('draws a declared name of a literal inside a try as ESLint does', { meta: { steps: 994 } }, () => {
    expect(arrowsOf('function f() { try { const x = 1 } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a property key of a literal inside a try as ESLint does', { meta: { steps: 1073 } }, () => {
    expect(arrowsOf('function f() { try { ({ k: 1 }) } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a class field key of a literal inside a try as ESLint does', { meta: { steps: 1171 } }, () => {
    expect(arrowsOf('function f() { try { (class { k = 1 }) } catch (e) {} }')).toEqual(['initial->s3_1->final;', 'initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a destructured default of literals inside a try as ESLint does', { meta: { steps: 1473 } }, () => {
    expect(arrowsOf('function f() { try { const { k = 1 } = {} } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_5->s2_6;\ns2_1->s2_5;\ns2_2->s2_4->s2_6->final;', 'initial->s1_1->final;'])
  })

  it('draws an assignment default of literals inside a try as ESLint does', { meta: { steps: 1650 } }, () => {
    expect(arrowsOf('function f() { let k; try { ({ k = 1 } = {}) } catch (e) {} }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_5->s2_6;\ns2_1->s2_5;\ns2_2->s2_4->s2_6->final;', 'initial->s1_1->final;'])
  })
})

describe('control flow', () => {
  it('draws a finally after a return as ESLint does', { meta: { steps: 950 } }, () => {
    expect(arrowsOf('function f() { try { return 1 } finally { g() } }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_4;\ns2_2->s2_4->final;', 'initial->s1_1->final;'])
  })

  it('draws a finally after a throw as ESLint does', { meta: { steps: 990 } }, () => {
    expect(arrowsOf('function f() { try { throw e } finally { g() } }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4;\ns2_1->s2_5;\ns2_2->s2_5;\ns2_3->s2_5->thrown;', 'initial->s1_1->final;'])
  })

  it('draws a finally after a break as ESLint does', { meta: { steps: 1115 } }, () => {
    expect(arrowsOf('function f() { while (c) { try { break } finally { g() } } }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_2->s2_5;\ns2_3->s2_5->final;', 'initial->s1_1->final;'])
  })

  it('draws a finally after a continue as ESLint does', { meta: { steps: 1122 } }, () => {
    expect(arrowsOf('function f() { while (c) { try { continue } finally { g() } } }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_2->s2_5;\ns2_3->s2_4->s2_2;\ns2_5->final;', 'initial->s1_1->final;'])
  })

  it('draws a finally that returns over a try that returns as ESLint does', { meta: { steps: 921 } }, () => {
    expect(arrowsOf('function f() { try { return 1 } finally { return 2 } }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_5;\ns2_1->s2_4->s2_6;\ns2_2->s2_4;\ns2_3->final;\ns2_4->final;\ns2_6->final;', 'initial->s1_1->final;'])
  })

  it('draws a try with a catch and a finally as ESLint does', { meta: { steps: 1523 } }, () => {
    expect(arrowsOf('function f() { try { g() } catch (e) { h() } finally { k() } }')).toEqual([
      'initial->s2_1->s2_2->s2_3->s2_4->s2_6;\ns2_1->s2_3;\ns2_2->s2_6;\ns2_3->s2_7;\ns2_4->s2_7;\ns2_6->final;\ns2_7->thrown;',
      'initial->s1_1->final;',
    ])
  })

  it('draws a catch that rethrows inside a finally as ESLint does', { meta: { steps: 1960 } }, () => {
    expect(arrowsOf('function f() { try { try { g() } catch (e) { throw e } finally { h() } } catch (e) {} }')).toEqual([
      'initial->s2_1->s2_2->s2_3->s2_4->s2_5->s2_7->s2_10->s2_12->s2_13;\ns2_1->s2_3;\ns2_2->s2_7;\ns2_3->s2_8->s2_11->s2_12;\ns2_4->s2_8;\ns2_5->s2_8;\ns2_7->s2_12;\ns2_10->s2_13;\ns2_8->s2_12;\ns2_13->final;',
      'initial->s1_1->final;',
    ])
  })

  it('draws nested finally blocks around a return as ESLint does', { meta: { steps: 1507 } }, () => {
    expect(arrowsOf('function f() { try { try { return 1 } finally { g() } } finally { h() } }')).toEqual([
      'initial->s2_1->s2_2->s2_3->s2_6->s2_9;\ns2_1->s2_4->s2_7->s2_10;\ns2_2->s2_4;\ns2_3->s2_10;\ns2_6->s2_10;\ns2_4->s2_10->final;\ns2_10->thrown;',
      'initial->s1_1->final;',
    ])
  })

  it('draws a labeled break out of nested loops as ESLint does', { meta: { steps: 2135 } }, () => {
    expect(arrowsOf('function f() { a: for (const x of xs) { for (const y of ys) { if (y) break a; g() } } }')).toEqual([
      'initial->s2_1->s2_3->s2_2->s2_4->s2_6->s2_5->s2_7->s2_8->s2_9->s2_10->s2_5;\ns2_3->s2_12;\ns2_6->s2_11->s2_2;\ns2_7->s2_10;\ns2_8->s2_12;\ns2_10->s2_11->s2_12->final;',
      'initial->s1_1->final;',
    ])
  })

  it('draws a labeled continue of an outer loop as ESLint does', { meta: { steps: 2334 } }, () => {
    expect(arrowsOf('function f() { a: for (let i = 0; i < n; i++) { for (const y of ys) { if (y) continue a } } }')).toEqual([
      'initial->s2_1->s2_2->s2_3->s2_6->s2_5->s2_7->s2_8->s2_4->s2_2->s2_12;\ns2_6->s2_11->s2_4;\ns2_7->s2_10->s2_5;\ns2_8->s2_9->s2_10->s2_11;\ns2_12->final;',
      'initial->s1_1->final;',
    ])
  })

  it('draws a labeled block broken out of as ESLint does', { meta: { steps: 1081 } }, () => {
    expect(arrowsOf('function f() { a: { if (c) break a; g() } }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_5;\ns2_1->s2_4;\ns2_2->s2_5->final;', 'initial->s1_1->final;'])
  })

  it('draws a for with no test as ESLint does', { meta: { steps: 1415 } }, () => {
    expect(arrowsOf('function f() { for (let i = 0; ; i++) { if (i > 3) break } }')).toEqual(['initial->s2_1->s2_3->s2_4->s2_5->s2_6->s2_2->s2_3->s2_6;\ns2_4->s2_7->final;', 'initial->s1_1->final;'])
  })

  it('draws a for with no update as ESLint does', { meta: { steps: 1316 } }, () => {
    expect(arrowsOf('function f() { for (let i = 0; i < n;) { i++ } }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_2->s2_4->final;', 'initial->s1_1->final;'])
  })

  it('draws a for with no init as ESLint does', { meta: { steps: 1403 } }, () => {
    expect(arrowsOf('function f() { let i = 0; for (; i < n; i++) g() }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_2->s2_5->final;', 'initial->s1_1->final;'])
  })

  it('draws a for whose test is always false as ESLint does', { meta: { steps: 756 } }, () => {
    expect(arrowsOf('function f() { for (; false; ) g() }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_2->s2_4->final;', 'initial->s1_1->final;'])
  })

  it('draws a while whose test is always true as ESLint does', { meta: { steps: 867 } }, () => {
    expect(arrowsOf('function f() { while (true) { if (c) break } }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_5->s2_6->s2_2;\ns2_3->s2_6;\ns2_4->s2_7->final;', 'initial->s1_1->final;'])
  })

  it('draws a do-while whose test is always false as ESLint does', { meta: { steps: 799 } }, () => {
    expect(arrowsOf('function f() { do { g() } while (false) }')).toEqual(['initial->s2_1->s2_2->s2_2->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a for...in over a call as ESLint does', { meta: { steps: 1119 } }, () => {
    expect(arrowsOf('function f() { for (const k in g()) h(k) }')).toEqual(['initial->s2_1->s2_3->s2_2->s2_4->s2_2;\ns2_3->s2_5;\ns2_4->s2_5->final;', 'initial->s1_1->final;'])
  })

  it('draws a for...of with a destructured left side as ESLint does', { meta: { steps: 1281 } }, () => {
    expect(arrowsOf('function f() { for (const [a, b] of xs) g(a, b) }')).toEqual(['initial->s2_1->s2_3->s2_2->s2_4->s2_2;\ns2_3->s2_5;\ns2_4->s2_5->final;', 'initial->s1_1->final;'])
  })

  it('draws a for await as ESLint does', { meta: { steps: 1302 } }, () => {
    expect(arrowsOf('function f() { async function* h() { for await (const x of xs) g(x) } }')).toEqual(['initial->s3_1->s3_3->s3_2->s3_4->s3_2;\ns3_3->s3_5;\ns3_4->s3_5->final;', 'initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it('draws a for...of whose body returns as ESLint does', { meta: { steps: 965 } }, () => {
    expect(arrowsOf('function f() { for (const x of xs) return x }')).toEqual(['initial->s2_1->s2_3->s2_2->s2_4->s2_5->s2_2;\ns2_3->s2_6;\ns2_5->s2_6;\ns2_4->final;\ns2_6->final;', 'initial->s1_1->final;'])
  })

  it('draws a while whose body continues as ESLint does', { meta: { steps: 1092 } }, () => {
    expect(arrowsOf('function f() { while (c) { if (d) continue; g() } }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_2->s2_7;\ns2_3->s2_6->s2_2;\ns2_4->s2_5->s2_6;\ns2_7->final;', 'initial->s1_1->final;'])
  })

  it('draws a do-while whose body breaks as ESLint does', { meta: { steps: 1071 } }, () => {
    expect(arrowsOf('function f() { do { if (d) break; g() } while (c) }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_5->s2_2->s2_5;\ns2_3->s2_6;\ns2_5->s2_6->final;', 'initial->s1_1->final;'])
  })

  it('draws an &&= assignment as ESLint does', { meta: { steps: 637 } }, () => {
    expect(arrowsOf('function f() { a &&= b }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a ||= assignment as ESLint does', { meta: { steps: 637 } }, () => {
    expect(arrowsOf('function f() { a ||= b }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a ??= assignment as ESLint does', { meta: { steps: 643 } }, () => {
    expect(arrowsOf('function f() { a ??= b }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('draws a chain of logical operators as ESLint does', { meta: { steps: 1042 } }, () => {
    expect(arrowsOf('function f() { x = (a && b || c) ?? d }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_5;\ns2_1->s2_3;\ns2_2->s2_4;\ns2_3->s2_5;\ns2_1->s2_4;\ns2_2->s2_5->final;', 'initial->s1_1->final;'])
  })

  it('draws an optional call chain as ESLint does', { meta: { steps: 1188 } }, () => {
    expect(arrowsOf('function f() { x = a?.b?.(c)?.[d] }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_7;\ns2_1->s2_7;\ns2_2->s2_7;\ns2_3->s2_7->final;', 'initial->s1_1->final;'])
  })

  it('draws a logical operator inside an if test as ESLint does', { meta: { steps: 970 } }, () => {
    expect(arrowsOf('function f() { if (a && (b || c)) g() }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_5;\ns2_1->s2_5;\ns2_2->s2_4;\ns2_3->s2_5->final;', 'initial->s1_1->final;'])
  })

  it('draws a conditional inside a logical operator as ESLint does', { meta: { steps: 1003 } }, () => {
    expect(arrowsOf('function f() { x = a && (b ? c : d) }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_5->s2_6;\ns2_1->s2_6;\ns2_2->s2_4->s2_5;\ns2_6->final;', 'initial->s1_1->final;'])
  })

  it('draws a yield inside a generator as ESLint does', { meta: { steps: 1037 } }, () => {
    expect(arrowsOf('function f() { function* h() { yield 1; yield* xs } }')).toEqual(['initial->s3_1->s3_2->s3_3;\ns3_1->final;\ns3_2->final;\ns3_3->final;\ns3_1->thrown;\ns3_2->thrown;', 'initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it('draws a switch that falls through as ESLint does', { meta: { steps: 1592 } }, () => {
    expect(arrowsOf('function f() { switch (x) { case 1: g(); case 2: h(); break; default: k() } }')).toEqual([
      'initial->s2_1->s2_2->s2_4->s2_5->s2_7->s2_8;\ns2_1->s2_3->s2_4->s2_8;\ns2_3->s2_6->s2_7;\ns2_8->final;',
      'initial->s1_1->final;',
    ])
  })

  it('draws a switch with a default first as ESLint does', { meta: { steps: 1132 } }, () => {
    expect(arrowsOf('function f() { switch (x) { default: g(); case 1: h() } }')).toEqual(['initial->s2_1->s2_3->s2_4->s2_5;\ns2_3->s2_2->s2_4;\ns2_5->final;', 'initial->s1_1->final;'])
  })

  it('draws a switch with no default as ESLint does', { meta: { steps: 1289 } }, () => {
    expect(arrowsOf('function f() { switch (x) { case 1: g(); break; case 2: h() } }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_5->s2_6;\ns2_1->s2_4->s2_5;\ns2_2->s2_6;\ns2_4->s2_6->final;', 'initial->s1_1->final;'])
  })

  it('draws an empty switch as ESLint does', { meta: { steps: 428 } }, () => {
    expect(arrowsOf('function f() { switch (x) {} }')).toEqual(['initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it('draws a switch inside a loop that continues as ESLint does', { meta: { steps: 1336 } }, () => {
    expect(arrowsOf('function f() { while (c) { switch (x) { case 1: continue; default: g() } } }')).toEqual([
      'initial->s2_1->s2_2->s2_3->s2_4->s2_2->s2_9;\ns2_3->s2_6->s2_7->s2_8->s2_2;\ns2_4->s2_5->s2_7;\ns2_9->final;',
      'initial->s1_1->final;',
    ])
  })

  it('draws a return inside a switch as ESLint does', { meta: { steps: 1041 } }, () => {
    expect(arrowsOf('function f() { switch (x) { case 1: return 1; default: return 2 } }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_5->s2_6->s2_7;\ns2_1->s2_4->s2_5;\ns2_2->final;\ns2_5->final;', 'initial->s1_1->final;'])
  })

  it('draws a throw after a return as ESLint does', { meta: { steps: 604 } }, () => {
    expect(arrowsOf('function f() { return 1; throw e }')).toEqual(['initial->s2_1->s2_2;\ns2_1->final;', 'initial->s1_1->final;'])
  })

  it('draws code after a break as ESLint does', { meta: { steps: 910 } }, () => {
    expect(arrowsOf('function f() { while (c) { break; g() } }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4->s2_2->s2_5;\ns2_3->s2_5->final;', 'initial->s1_1->final;'])
  })

  it('draws an arrow with an expression body as ESLint does', { meta: { steps: 933 } }, () => {
    expect(arrowsOf('function f() { const h = (a) => a && b }')).toEqual(['initial->s3_1->s3_2->s3_3;\ns3_1->s3_3->final;', 'initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it('draws a default parameter as ESLint does', { meta: { steps: 1159 } }, () => {
    expect(arrowsOf('function f() { function h(a = b || c) { return a } }')).toEqual(['initial->s3_1->s3_2->s3_3->s3_4->s3_5->s3_6;\ns3_1->s3_5;\ns3_2->s3_4;\ns3_5->final;', 'initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it('draws a class with a static block as ESLint does', { meta: { steps: 976 } }, () => {
    expect(arrowsOf('function f() { class C { static { if (c) g() } } }')).toEqual(['initial->s3_1->s3_2->s3_3;\ns3_1->s3_3->final;', 'initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it('draws a class field initializer as ESLint does', { meta: { steps: 1033 } }, () => {
    expect(arrowsOf('function f() { class C { k = a ? 1 : 2 } }')).toEqual(['initial->s3_1->s3_2->s3_4;\ns3_1->s3_3->s3_4->final;', 'initial->s2_1->final;', 'initial->s1_1->final;'])
  })

  it('draws a getter and a computed method as ESLint does', { meta: { steps: 1633 } }, () => {
    expect(arrowsOf('function f() { const o = { get k() { return 1 }, [a ? b : c]() {} } }')).toEqual([
      'initial->s3_1->s3_2;\ns3_1->final;',
      'initial->s4_1->final;',
      'initial->s2_1->s2_2->s2_4;\ns2_1->s2_3->s2_4->final;',
      'initial->s1_1->final;',
    ])
  })

  it('draws an if with an else if chain as ESLint does', { meta: { steps: 1296 } }, () => {
    expect(arrowsOf('function f() { if (a) g(); else if (b) h(); else k() }')).toEqual(['initial->s2_1->s2_2->s2_7;\ns2_1->s2_3->s2_4->s2_6->s2_7;\ns2_3->s2_5->s2_6;\ns2_7->final;', 'initial->s1_1->final;'])
  })

  it('draws a nested function after a return as ESLint does', { meta: { steps: 907 } }, () => {
    expect(arrowsOf('function f() { return h(); function h() { return 1 } }')).toEqual(['initial->s3_1->s3_2;\ns3_1->final;', 'initial->s2_1->s2_2;\ns2_1->final;', 'initial->s1_1->final;'])
  })
})

describe('reachable segments', () => {
  it('marks the segments of a label inside a try reachable as ESLint does', { meta: { steps: 1083 } }, () => {
    expect(segmentsOf('function f() { try { a: b() } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>', 's1_1>'])
  })

  it('marks the segments of the label a break names inside a try reachable as ESLint does', { meta: { steps: 1316 } }, () => {
    expect(segmentsOf('function f() { a: while (c) { try { break a } catch (e) {} } }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_7 s2_3>s2_4,s2_7 s2_4!>s2_5,s2_6 s2_5!>s2_6 s2_6!>s2_2 s2_7>', 's1_1>'])
  })

  it('marks the segments of the label a continue names inside a try reachable as ESLint does', { meta: { steps: 1326 } }, () => {
    expect(segmentsOf('function f() { a: while (c) { try { continue a } catch (e) {} } }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_7 s2_3>s2_2,s2_4 s2_4!>s2_5,s2_6 s2_5!>s2_6 s2_6!>s2_2 s2_7>', 's1_1>'])
  })

  it('marks the segments of an array pattern inside a try reachable as ESLint does', { meta: { steps: 1279 } }, () => {
    expect(segmentsOf('function f() { let x; try { [x] = y } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>', 's1_1>'])
  })

  it('marks the segments of a rest element inside a try reachable as ESLint does', { meta: { steps: 1355 } }, () => {
    expect(segmentsOf('function f() { let x; try { [...x] = y } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>', 's1_1>'])
  })

  it('marks the segments of a catch parameter inside a try reachable as ESLint does', { meta: { steps: 1334 } }, () => {
    expect(segmentsOf('function f() { try { try { g() } catch (e) {} } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>s2_5,s2_6 s2_5>s2_6 s2_6>', 's1_1>'])
  })

  it('marks the segments of the name of a function declaration inside a try reachable as ESLint does', { meta: { steps: 922 } }, () => {
    expect(segmentsOf('function f() { try { function g() {} } catch (e) {} }')).toEqual(['s3_1>', 's2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of the name of a function expression inside a try reachable as ESLint does', { meta: { steps: 999 } }, () => {
    expect(segmentsOf('function f() { try { (function g() {}) } catch (e) {} }')).toEqual(['s3_1>', 's2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of the name of a class declaration inside a try reachable as ESLint does', { meta: { steps: 917 } }, () => {
    expect(segmentsOf('function f() { try { class C {} } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of the name of a class expression inside a try reachable as ESLint does', { meta: { steps: 993 } }, () => {
    expect(segmentsOf('function f() { try { (class C {}) } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a declared name inside a try reachable as ESLint does', { meta: { steps: 994 } }, () => {
    expect(segmentsOf('function f() { try { const x = 1 } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a property key inside a try reachable as ESLint does', { meta: { steps: 1073 } }, () => {
    expect(segmentsOf('function f() { try { ({ k: 1 }) } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a computed property key inside a try reachable as ESLint does', { meta: { steps: 1109 } }, () => {
    expect(segmentsOf('function f() { try { ({ [k]: 1 }) } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>', 's1_1>'])
  })

  it('marks the segments of a shorthand property inside a try reachable as ESLint does', { meta: { steps: 1118 } }, () => {
    expect(segmentsOf('function f() { try { ({ k }) } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>', 's1_1>'])
  })

  it('marks the segments of a class field key inside a try reachable as ESLint does', { meta: { steps: 1171 } }, () => {
    expect(segmentsOf('function f() { try { (class { k = 1 }) } catch (e) {} }')).toEqual(['s3_1>', 's2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a method key inside a try reachable as ESLint does', { meta: { steps: 1223 } }, () => {
    expect(segmentsOf('function f() { try { (class { m() {} }) } catch (e) {} }')).toEqual(['s3_1>', 's2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a default value inside a try reachable as ESLint does', { meta: { steps: 1479 } }, () => {
    expect(segmentsOf('function f() { try { const { k = 1 } = o } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_5 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>s2_5,s2_6 s2_5>s2_6 s2_6>', 's1_1>'])
  })

  it('marks the segments of a plain read inside a try reachable as ESLint does', { meta: { steps: 884 } }, () => {
    expect(segmentsOf('function f() { try { x } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>', 's1_1>'])
  })

  it('marks the segments of a label alone inside a try reachable as ESLint does', { meta: { steps: 916 } }, () => {
    expect(segmentsOf('function f() { try { a: ; } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of an array pattern of literals inside a try reachable as ESLint does', { meta: { steps: 1315 } }, () => {
    expect(segmentsOf('function f() { let x; try { [x] = [1] } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a rest element of literals inside a try reachable as ESLint does', { meta: { steps: 1391 } }, () => {
    expect(segmentsOf('function f() { let x; try { [...x] = [1] } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a catch parameter alone inside a try reachable as ESLint does', { meta: { steps: 1092 } }, () => {
    expect(segmentsOf('function f() { try { try {} catch (e) {} } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>s2_4,s2_5 s2_4>s2_5 s2_5>', 's1_1>'])
  })

  it('marks the segments of a declared name of a literal inside a try reachable as ESLint does', { meta: { steps: 994 } }, () => {
    expect(segmentsOf('function f() { try { const x = 1 } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a property key of a literal inside a try reachable as ESLint does', { meta: { steps: 1073 } }, () => {
    expect(segmentsOf('function f() { try { ({ k: 1 }) } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a class field key of a literal inside a try reachable as ESLint does', { meta: { steps: 1171 } }, () => {
    expect(segmentsOf('function f() { try { (class { k = 1 }) } catch (e) {} }')).toEqual(['s3_1>', 's2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a destructured default of literals inside a try reachable as ESLint does', { meta: { steps: 1473 } }, () => {
    expect(segmentsOf('function f() { try { const { k = 1 } = {} } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_5 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>s2_5,s2_6 s2_5>s2_6 s2_6>', 's1_1>'])
  })

  it('marks the segments of an assignment default of literals inside a try reachable as ESLint does', { meta: { steps: 1650 } }, () => {
    expect(segmentsOf('function f() { let k; try { ({ k = 1 } = {}) } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_5 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>s2_5,s2_6 s2_5>s2_6 s2_6>', 's1_1>'])
  })

  it('marks the segments of a finally after a return reachable as ESLint does', { meta: { steps: 950 } }, () => {
    expect(segmentsOf('function f() { try { return 1 } finally { g() } }')).toEqual(['s2_1>s2_2,s2_4 s2_2!>s2_3,s2_4 s2_3!> s2_4>', 's1_1>'])
  })

  it('marks the segments of a finally after a throw reachable as ESLint does', { meta: { steps: 990 } }, () => {
    expect(segmentsOf('function f() { try { throw e } finally { g() } }')).toEqual(['s2_1>s2_2,s2_5 s2_2>s2_3,s2_5 s2_3!>s2_4,s2_5 s2_4!> s2_5>', 's1_1>'])
  })

  it('marks the segments of a finally after a break reachable as ESLint does', { meta: { steps: 1115 } }, () => {
    expect(segmentsOf('function f() { while (c) { try { break } finally { g() } } }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_5 s2_3>s2_4,s2_5 s2_4!>s2_2 s2_5>', 's1_1>'])
  })

  it('marks the segments of a finally after a continue reachable as ESLint does', { meta: { steps: 1122 } }, () => {
    expect(segmentsOf('function f() { while (c) { try { continue } finally { g() } } }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_5 s2_3>s2_2,s2_4 s2_4!>s2_2 s2_5>', 's1_1>'])
  })

  it('marks the segments of a finally that returns over a try that returns reachable as ESLint does', { meta: { steps: 921 } }, () => {
    expect(segmentsOf('function f() { try { return 1 } finally { return 2 } }')).toEqual(['s2_1>s2_2,s2_4 s2_2!>s2_3,s2_4 s2_3!>s2_5 s2_4>s2_6 s2_5!> s2_6!>', 's1_1>'])
  })

  it('marks the segments of a try with a catch and a finally reachable as ESLint does', { meta: { steps: 1523 } }, () => {
    expect(segmentsOf('function f() { try { g() } catch (e) { h() } finally { k() } }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_6 s2_3>s2_4,s2_7 s2_4>s2_6,s2_7 s2_6> s2_7>', 's1_1>'])
  })

  it('marks the segments of a catch that rethrows inside a finally reachable as ESLint does', { meta: { steps: 1960 } }, () => {
    expect(segmentsOf('function f() { try { try { g() } catch (e) { throw e } finally { h() } } catch (e) {} }')).toEqual([
      's2_10>s2_12,s2_13 s2_11>s2_12 s2_12>s2_13 s2_13> s2_1>s2_2,s2_3 s2_2>s2_3,s2_7 s2_3>s2_4,s2_8 s2_4>s2_5,s2_8 s2_5!>s2_7,s2_8 s2_7>s2_10,s2_12 s2_8>s2_11,s2_12',
      's1_1>',
    ])
  })

  it('marks the segments of nested finally blocks around a return reachable as ESLint does', { meta: { steps: 1507 } }, () => {
    expect(segmentsOf('function f() { try { try { return 1 } finally { g() } } finally { h() } }')).toEqual(['s2_10> s2_1>s2_2,s2_4 s2_2!>s2_3,s2_4 s2_3!>s2_6,s2_10 s2_4>s2_7,s2_10 s2_6!>s2_9,s2_10 s2_7>s2_10 s2_9!>', 's1_1>'])
  })

  it('marks the segments of a labeled break out of nested loops reachable as ESLint does', { meta: { steps: 2135 } }, () => {
    expect(segmentsOf('function f() { a: for (const x of xs) { for (const y of ys) { if (y) break a; g() } } }')).toEqual([
      's2_10>s2_5,s2_11 s2_11>s2_2,s2_12 s2_12> s2_1>s2_3 s2_2>s2_4 s2_3>s2_2,s2_12 s2_4>s2_6 s2_5>s2_7 s2_6>s2_5,s2_11 s2_7>s2_8,s2_10 s2_8>s2_9,s2_12 s2_9!>s2_10',
      's1_1>',
    ])
  })

  it('marks the segments of a labeled continue of an outer loop reachable as ESLint does', { meta: { steps: 2334 } }, () => {
    expect(segmentsOf('function f() { a: for (let i = 0; i < n; i++) { for (const y of ys) { if (y) continue a } } }')).toEqual([
      's2_10>s2_5,s2_11 s2_11>s2_4 s2_12> s2_1>s2_2 s2_2>s2_3,s2_12 s2_3>s2_6 s2_4>s2_2 s2_5>s2_7 s2_6>s2_5,s2_11 s2_7>s2_8,s2_10 s2_8>s2_4,s2_9 s2_9!>s2_10',
      's1_1>',
    ])
  })

  it('marks the segments of a labeled block broken out of reachable as ESLint does', { meta: { steps: 1081 } }, () => {
    expect(segmentsOf('function f() { a: { if (c) break a; g() } }')).toEqual(['s2_1>s2_2,s2_4 s2_2>s2_3,s2_5 s2_3!>s2_4 s2_4>s2_5 s2_5>', 's1_1>'])
  })

  it('marks the segments of a for with no test reachable as ESLint does', { meta: { steps: 1415 } }, () => {
    expect(segmentsOf('function f() { for (let i = 0; ; i++) { if (i > 3) break } }')).toEqual(['s2_1>s2_3 s2_2>s2_3 s2_3>s2_4,s2_6 s2_4>s2_5,s2_7 s2_5!>s2_6 s2_6>s2_2 s2_7>', 's1_1>'])
  })

  it('marks the segments of a for with no update reachable as ESLint does', { meta: { steps: 1316 } }, () => {
    expect(segmentsOf('function f() { for (let i = 0; i < n;) { i++ } }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_4 s2_3>s2_2 s2_4>', 's1_1>'])
  })

  it('marks the segments of a for with no init reachable as ESLint does', { meta: { steps: 1403 } }, () => {
    expect(segmentsOf('function f() { let i = 0; for (; i < n; i++) g() }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_5 s2_3>s2_4 s2_4>s2_2 s2_5>', 's1_1>'])
  })

  it('marks the segments of a for whose test is always false reachable as ESLint does', { meta: { steps: 756 } }, () => {
    expect(segmentsOf('function f() { for (; false; ) g() }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_4 s2_3>s2_2 s2_4>', 's1_1>'])
  })

  it('marks the segments of a while whose test is always true reachable as ESLint does', { meta: { steps: 867 } }, () => {
    expect(segmentsOf('function f() { while (true) { if (c) break } }')).toEqual(['s2_1>s2_2 s2_2>s2_3 s2_3>s2_4,s2_6 s2_4>s2_5,s2_7 s2_5!>s2_6 s2_6>s2_2 s2_7>', 's1_1>'])
  })

  it('marks the segments of a do-while whose test is always false reachable as ESLint does', { meta: { steps: 799 } }, () => {
    expect(segmentsOf('function f() { do { g() } while (false) }')).toEqual(['s2_1>s2_2 s2_2>s2_2,s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a for...in over a call reachable as ESLint does', { meta: { steps: 1119 } }, () => {
    expect(segmentsOf('function f() { for (const k in g()) h(k) }')).toEqual(['s2_1>s2_3 s2_2>s2_4 s2_3>s2_2,s2_5 s2_4>s2_2,s2_5 s2_5>', 's1_1>'])
  })

  it('marks the segments of a for...of with a destructured left side reachable as ESLint does', { meta: { steps: 1281 } }, () => {
    expect(segmentsOf('function f() { for (const [a, b] of xs) g(a, b) }')).toEqual(['s2_1>s2_3 s2_2>s2_4 s2_3>s2_2,s2_5 s2_4>s2_2,s2_5 s2_5>', 's1_1>'])
  })

  it('marks the segments of a for await reachable as ESLint does', { meta: { steps: 1302 } }, () => {
    expect(segmentsOf('function f() { async function* h() { for await (const x of xs) g(x) } }')).toEqual(['s3_1>s3_3 s3_2>s3_4 s3_3>s3_2,s3_5 s3_4>s3_2,s3_5 s3_5>', 's2_1>', 's1_1>'])
  })

  it('marks the segments of a for...of whose body returns reachable as ESLint does', { meta: { steps: 965 } }, () => {
    expect(segmentsOf('function f() { for (const x of xs) return x }')).toEqual(['s2_1>s2_3 s2_2>s2_4 s2_3>s2_2,s2_6 s2_4>s2_5 s2_5!>s2_2,s2_6 s2_6>', 's1_1>'])
  })

  it('marks the segments of a while whose body continues reachable as ESLint does', { meta: { steps: 1092 } }, () => {
    expect(segmentsOf('function f() { while (c) { if (d) continue; g() } }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_7 s2_3>s2_4,s2_6 s2_4>s2_2,s2_5 s2_5!>s2_6 s2_6>s2_2 s2_7>', 's1_1>'])
  })

  it('marks the segments of a do-while whose body breaks reachable as ESLint does', { meta: { steps: 1071 } }, () => {
    expect(segmentsOf('function f() { do { if (d) break; g() } while (c) }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_5 s2_3>s2_4,s2_6 s2_4!>s2_5 s2_5>s2_2,s2_6 s2_6>', 's1_1>'])
  })

  it('marks the segments of an &&= assignment reachable as ESLint does', { meta: { steps: 637 } }, () => {
    expect(segmentsOf('function f() { a &&= b }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a ||= assignment reachable as ESLint does', { meta: { steps: 637 } }, () => {
    expect(segmentsOf('function f() { a ||= b }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a ??= assignment reachable as ESLint does', { meta: { steps: 643 } }, () => {
    expect(segmentsOf('function f() { a ??= b }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a chain of logical operators reachable as ESLint does', { meta: { steps: 1042 } }, () => {
    expect(segmentsOf('function f() { x = (a && b || c) ?? d }')).toEqual(['s2_1>s2_2,s2_3,s2_4 s2_2>s2_3,s2_4,s2_5 s2_3>s2_4,s2_5 s2_4>s2_5 s2_5>', 's1_1>'])
  })

  it('marks the segments of an optional call chain reachable as ESLint does', { meta: { steps: 1188 } }, () => {
    expect(segmentsOf('function f() { x = a?.b?.(c)?.[d] }')).toEqual(['s2_1>s2_2,s2_7 s2_2>s2_3,s2_7 s2_3>s2_4,s2_7 s2_4>s2_7 s2_7>', 's1_1>'])
  })

  it('marks the segments of a logical operator inside an if test reachable as ESLint does', { meta: { steps: 970 } }, () => {
    expect(segmentsOf('function f() { if (a && (b || c)) g() }')).toEqual(['s2_1>s2_2,s2_5 s2_2>s2_3,s2_4 s2_3>s2_4,s2_5 s2_4>s2_5 s2_5>', 's1_1>'])
  })

  it('marks the segments of a conditional inside a logical operator reachable as ESLint does', { meta: { steps: 1003 } }, () => {
    expect(segmentsOf('function f() { x = a && (b ? c : d) }')).toEqual(['s2_1>s2_2,s2_6 s2_2>s2_3,s2_4 s2_3>s2_5 s2_4>s2_5 s2_5>s2_6 s2_6>', 's1_1>'])
  })

  it('marks the segments of a yield inside a generator reachable as ESLint does', { meta: { steps: 1037 } }, () => {
    expect(segmentsOf('function f() { function* h() { yield 1; yield* xs } }')).toEqual(['s3_1>s3_2 s3_2>s3_3 s3_3>', 's2_1>', 's1_1>'])
  })

  it('marks the segments of a switch that falls through reachable as ESLint does', { meta: { steps: 1592 } }, () => {
    expect(segmentsOf('function f() { switch (x) { case 1: g(); case 2: h(); break; default: k() } }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_4 s2_3>s2_4,s2_6 s2_4>s2_5,s2_8 s2_5!>s2_7 s2_6>s2_7 s2_7>s2_8 s2_8>', 's1_1>'])
  })

  it('marks the segments of a switch with a default first reachable as ESLint does', { meta: { steps: 1132 } }, () => {
    expect(segmentsOf('function f() { switch (x) { default: g(); case 1: h() } }')).toEqual(['s2_1>s2_3 s2_2>s2_4 s2_3>s2_4,s2_2 s2_4>s2_5 s2_5>', 's1_1>'])
  })

  it('marks the segments of a switch with no default reachable as ESLint does', { meta: { steps: 1289 } }, () => {
    expect(segmentsOf('function f() { switch (x) { case 1: g(); break; case 2: h() } }')).toEqual(['s2_1>s2_2,s2_4 s2_2>s2_3,s2_6 s2_3!>s2_5 s2_4>s2_5,s2_6 s2_5>s2_6 s2_6>', 's1_1>'])
  })

  it('marks the segments of an empty switch reachable as ESLint does', { meta: { steps: 428 } }, () => {
    expect(segmentsOf('function f() { switch (x) {} }')).toEqual(['s2_1>', 's1_1>'])
  })

  it('marks the segments of a switch inside a loop that continues reachable as ESLint does', { meta: { steps: 1336 } }, () => {
    expect(segmentsOf('function f() { while (c) { switch (x) { case 1: continue; default: g() } } }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_9 s2_3>s2_4,s2_6 s2_4>s2_2,s2_5 s2_5!>s2_7 s2_6>s2_7 s2_7>s2_8 s2_8>s2_2 s2_9>', 's1_1>'])
  })

  it('marks the segments of a return inside a switch reachable as ESLint does', { meta: { steps: 1041 } }, () => {
    expect(segmentsOf('function f() { switch (x) { case 1: return 1; default: return 2 } }')).toEqual(['s2_1>s2_2,s2_4 s2_2>s2_3 s2_3!>s2_5 s2_4>s2_5 s2_5>s2_6 s2_6!>s2_7 s2_7!>', 's1_1>'])
  })

  it('marks the segments of a throw after a return reachable as ESLint does', { meta: { steps: 604 } }, () => {
    expect(segmentsOf('function f() { return 1; throw e }')).toEqual(['s2_1>s2_2 s2_2!>', 's1_1>'])
  })

  it('marks the segments of code after a break reachable as ESLint does', { meta: { steps: 910 } }, () => {
    expect(segmentsOf('function f() { while (c) { break; g() } }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_5 s2_3>s2_4,s2_5 s2_4!>s2_2 s2_5>', 's1_1>'])
  })

  it('marks the segments of an arrow with an expression body reachable as ESLint does', { meta: { steps: 933 } }, () => {
    expect(segmentsOf('function f() { const h = (a) => a && b }')).toEqual(['s3_1>s3_2,s3_3 s3_2>s3_3 s3_3>', 's2_1>', 's1_1>'])
  })

  it('marks the segments of a default parameter reachable as ESLint does', { meta: { steps: 1159 } }, () => {
    expect(segmentsOf('function f() { function h(a = b || c) { return a } }')).toEqual(['s3_1>s3_2,s3_5 s3_2>s3_3,s3_4 s3_3>s3_4 s3_4>s3_5 s3_5>s3_6 s3_6!>', 's2_1>', 's1_1>'])
  })

  it('marks the segments of a class with a static block reachable as ESLint does', { meta: { steps: 976 } }, () => {
    expect(segmentsOf('function f() { class C { static { if (c) g() } } }')).toEqual(['s3_1>s3_2,s3_3 s3_2>s3_3 s3_3>', 's2_1>', 's1_1>'])
  })

  it('marks the segments of a class field initializer reachable as ESLint does', { meta: { steps: 1033 } }, () => {
    expect(segmentsOf('function f() { class C { k = a ? 1 : 2 } }')).toEqual(['s3_1>s3_2,s3_3 s3_2>s3_4 s3_3>s3_4 s3_4>', 's2_1>', 's1_1>'])
  })

  it('marks the segments of a getter and a computed method reachable as ESLint does', { meta: { steps: 1633 } }, () => {
    expect(segmentsOf('function f() { const o = { get k() { return 1 }, [a ? b : c]() {} } }')).toEqual(['s3_1>s3_2 s3_2!>', 's4_1>', 's2_1>s2_2,s2_3 s2_2>s2_4 s2_3>s2_4 s2_4>', 's1_1>'])
  })

  it('marks the segments of an if with an else if chain reachable as ESLint does', { meta: { steps: 1296 } }, () => {
    expect(segmentsOf('function f() { if (a) g(); else if (b) h(); else k() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_7 s2_3>s2_4,s2_5 s2_4>s2_6 s2_5>s2_6 s2_6>s2_7 s2_7>', 's1_1>'])
  })

  it('marks the segments of a nested function after a return reachable as ESLint does', { meta: { steps: 907 } }, () => {
    expect(segmentsOf('function f() { return h(); function h() { return 1 } }')).toEqual(['s3_1>s3_2 s3_2!>', 's2_1>s2_2 s2_2!>', 's1_1>'])
  })

  it('draws a logical test inside a conditional as ESLint does', { meta: { steps: 1027 } }, () => {
    expect(arrowsOf('function f() { return a === b && c ? 1 : 0 }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_5->s2_6;\ns2_1->s2_4->s2_5;\ns2_2->s2_4;\ns2_5->final;', 'initial->s1_1->final;'])
  })

  it('marks the segments of a logical test inside a conditional reachable as ESLint does', { meta: { steps: 1027 } }, () => {
    expect(segmentsOf('function f() { return a === b && c ? 1 : 0 }')).toEqual(['s2_1>s2_2,s2_4 s2_2>s2_3,s2_4 s2_3>s2_5 s2_4>s2_5 s2_5>s2_6 s2_6!>', 's1_1>'])
  })

  it('draws a for...of yielding inside a generator as ESLint does', { meta: { steps: 1382 } }, () => {
    expect(arrowsOf('function* f() { if (a) { for (const m of ms) { yield m } } }')).toEqual([
      'initial->s2_1->s2_2->s2_4->s2_3->s2_5->s2_6->s2_3;\ns2_1->s2_8;\ns2_4->s2_7->s2_8;\ns2_6->s2_7;\ns2_5->final;\ns2_8->final;\ns2_5->thrown;',
      'initial->s1_1->final;',
    ])
  })

  it('marks the segments of a for...of yielding inside a generator reachable as ESLint does', { meta: { steps: 1382 } }, () => {
    expect(segmentsOf('function* f() { if (a) { for (const m of ms) { yield m } } }')).toEqual(['s2_1>s2_2,s2_8 s2_2>s2_4 s2_3>s2_5 s2_4>s2_3,s2_7 s2_5>s2_6 s2_6>s2_3,s2_7 s2_7>s2_8 s2_8>', 's1_1>'])
  })

  it('draws code after a try with only a finally as ESLint does', { meta: { steps: 1176 } }, () => {
    expect(arrowsOf('function f() { try { g() } finally { h() } return 1 }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_5;\ns2_1->s2_4;\ns2_2->s2_4;\ns2_3->final;\ns2_4->thrown;', 'initial->s1_1->final;'])
  })

  it('marks the segments of code after a try with only a finally reachable as ESLint does', { meta: { steps: 1176 } }, () => {
    expect(segmentsOf('function f() { try { g() } finally { h() } return 1 }')).toEqual(['s2_1>s2_2,s2_4 s2_2>s2_3,s2_4 s2_3>s2_5 s2_4> s2_5!>', 's1_1>'])
  })

  it('draws an optional chain ending in a call as ESLint does', { meta: { steps: 878 } }, () => {
    expect(arrowsOf('function f() { return o?.p.q() }')).toEqual(['initial->s2_1->s2_2->s2_3->s2_4;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('marks the segments of an optional chain ending in a call reachable as ESLint does', { meta: { steps: 878 } }, () => {
    expect(segmentsOf('function f() { return o?.p.q() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>s2_4 s2_4!>', 's1_1>'])
  })

  it('draws an optional call as a statement as ESLint does', { meta: { steps: 744 } }, () => {
    expect(arrowsOf('function f() { a?.b() }')).toEqual(['initial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;', 'initial->s1_1->final;'])
  })

  it('marks the segments of an optional call as a statement reachable as ESLint does', { meta: { steps: 744 } }, () => {
    expect(segmentsOf('function f() { a?.b() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it("marks the segments of a logical operator inside a conditional's branch reachable as ESLint does", { meta: { steps: 1005 } }, () => {
    expect(segmentsOf('function f() { x = a ? b && c : d }')).toEqual(['s2_1>s2_2,s2_5 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>s2_6 s2_5>s2_6 s2_6>', 's1_1>'])
  })

  it("marks the segments of a logical operator as a switch case's test reachable as ESLint does", { meta: { steps: 996 } }, () => {
    expect(segmentsOf('function f() { switch (x) { case a && b: g() } }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>s2_4,s2_5 s2_4>s2_5 s2_5>', 's1_1>'])
  })

  it('marks the segments of a while whose test is a truthy number reachable as ESLint does', { meta: { steps: 698 } }, () => {
    expect(segmentsOf('function f() { while (1) { break } }')).toEqual(['s2_1>s2_2 s2_2>s2_3 s2_3>s2_4,s2_5 s2_4!>s2_2 s2_5>', 's1_1>'])
  })

  it('marks the segments of a do-while whose test is always true reachable as ESLint does', { meta: { steps: 853 } }, () => {
    expect(segmentsOf('function f() { do { if (c) break } while (true) }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_5 s2_3>s2_4,s2_6 s2_4!>s2_5 s2_5>s2_2 s2_6>', 's1_1>'])
  })

  it('marks the segments of a declared name read from a variable inside a try reachable as ESLint does', { meta: { steps: 1030 } }, () => {
    expect(segmentsOf('function f() { try { var x = y } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>', 's1_1>'])
  })

  it('marks the segments of a property value read inside a try reachable as ESLint does', { meta: { steps: 1111 } }, () => {
    expect(segmentsOf('function f() { try { ({ k: v }) } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>', 's1_1>'])
  })

  it('marks the segments of a call of a literal inside a try reachable as ESLint does', { meta: { steps: 928 } }, () => {
    expect(segmentsOf('function f() { try { (1)() } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>', 's1_1>'])
  })

  it('marks the segments of a computed member of a literal inside a try reachable as ESLint does', { meta: { steps: 993 } }, () => {
    expect(segmentsOf('function f() { try { (1)[0] } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>', 's1_1>'])
  })

  it('marks the segments of a new of a literal inside a try reachable as ESLint does', { meta: { steps: 951 } }, () => {
    expect(segmentsOf('function f() { try { new (1)() } catch (e) {} }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_4 s2_3>s2_4 s2_4>', 's1_1>'])
  })

  it('marks the segments of a labeled try whose catch breaks out of it reachable as ESLint does', { meta: { steps: 1271 } }, () => {
    expect(segmentsOf('function f() { a: try { g() } catch (e) { break a } }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_5 s2_3>s2_4,s2_6 s2_4!>s2_5 s2_5>s2_6 s2_6>', 's1_1>'])
  })

  it('marks the segments of a labeled block broken out of inside a later switch case reachable as ESLint does', { meta: { steps: 1978 } }, () => {
    expect(segmentsOf('function f() { switch (x) { case 0: g0(); case 1: a: { if (d) break a; g() } } k() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_4 s2_3>s2_4,s2_9 s2_4>s2_5,s2_7 s2_5>s2_6,s2_8 s2_6!>s2_7 s2_7>s2_8 s2_8>s2_9 s2_9>', 's1_1>'])
  })

  it('marks the segments of a finally nested in a finally around a return reachable as ESLint does', { meta: { steps: 2533 } }, () => {
    expect(segmentsOf('function f() { try { try { if (z) return 0 } finally { try { g() } finally { h() } } } finally { m() } k() }')).toEqual([
      's2_10>s2_17,s2_23 s2_11>s2_18,s2_23 s2_12>s2_19,s2_23 s2_13>s2_20,s2_23 s2_17>s2_22,s2_23 s2_18>s2_23 s2_19>s2_23 s2_1>s2_3,s2_5,s2_7 s2_20>s2_23 s2_22> s2_23> s2_3>s2_4,s2_7 s2_4!>s2_5 s2_5>s2_6,s2_7 s2_6>s2_8,s2_12 s2_7>s2_9,s2_13 s2_8>s2_10,s2_12 s2_9>s2_11,s2_13',
      's1_1>',
    ])
  })

  it('marks the segments of a break and a continue out of a finally reachable as ESLint does', { meta: { steps: 1705 } }, () => {
    expect(segmentsOf('function f() { while (c) { try { if (a) break; g() } finally { if (b) continue } } }')).toEqual([
      's2_10>s2_2,s2_12 s2_11>s2_13 s2_12!>s2_14 s2_13!>s2_15 s2_14>s2_2 s2_15> s2_16> s2_1>s2_2 s2_2>s2_3,s2_16 s2_3>s2_5,s2_7,s2_9 s2_5>s2_6,s2_16 s2_6!>s2_7 s2_7>s2_8,s2_9 s2_8>s2_10,s2_14 s2_9>s2_11,s2_15',
      's1_1>',
    ])
  })

  it('marks the segments of a labeled block broken out of twice reachable as ESLint does', { meta: { steps: 1619 } }, () => {
    expect(segmentsOf('function f() { a: { if (x) break a; if (y) break a; g() } h() }')).toEqual(['s2_1>s2_2,s2_4 s2_2>s2_3,s2_8 s2_3!>s2_4 s2_4>s2_5,s2_7 s2_5>s2_6,s2_8 s2_6!>s2_7 s2_7>s2_8 s2_8>', 's1_1>'])
  })

  it('marks the segments of a finally nested in a finally reachable as ESLint does', { meta: { steps: 1586 } }, () => {
    expect(segmentsOf('function f() { try { g() } finally { try { h() } finally { k() } } }')).toEqual(['s2_10> s2_1>s2_2,s2_4 s2_2>s2_3,s2_4 s2_3>s2_5,s2_9 s2_4>s2_6,s2_10 s2_5>s2_7,s2_9 s2_6>s2_8,s2_10 s2_7> s2_8> s2_9>', 's1_1>'])
  })

  it('marks the segments of a try with a finally inside a catch reachable as ESLint does', { meta: { steps: 1870 } }, () => {
    expect(segmentsOf('function f() { try { g0() } catch (e) { try { g() } finally { h() } } k() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_7 s2_3>s2_4,s2_6 s2_4>s2_5,s2_6 s2_5>s2_7 s2_6> s2_7>', 's1_1>'])
  })

  it('marks the segments of a return through a finally nested in a finally reachable as ESLint does', { meta: { steps: 1731 } }, () => {
    expect(segmentsOf('function f() { try { g0() } finally { try { return 1 } finally { h() } } k() }')).toEqual([
      's2_10> s2_1>s2_2,s2_4 s2_2>s2_3,s2_4 s2_3>s2_5,s2_9 s2_4>s2_6,s2_10 s2_5!>s2_7,s2_9 s2_6!>s2_8,s2_10 s2_7!> s2_8!> s2_9>',
      's1_1>',
    ])
  })

  it('marks the segments of a yield inside a catch with a finally reachable as ESLint does', { meta: { steps: 1542 } }, () => {
    expect(segmentsOf('function* f() { try { g() } catch (e) { yield 1 } finally { h() } }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_6 s2_3>s2_4,s2_7 s2_4>s2_6,s2_7 s2_6> s2_7>', 's1_1>'])
  })

  it('marks the segments of a while inside a catch reachable as ESLint does', { meta: { steps: 1682 } }, () => {
    expect(segmentsOf('function f() { try { g0() } catch (e) { while (c) { g() } } k() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_4,s2_7 s2_3>s2_4 s2_4>s2_5,s2_6 s2_5>s2_4 s2_6>s2_7 s2_7>', 's1_1>'])
  })

  it('marks the segments of a do-while inside a catch reachable as ESLint does', { meta: { steps: 1662 } }, () => {
    expect(segmentsOf('function f() { try { g0() } catch (e) { do { g() } while (c) } k() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_6 s2_3>s2_4 s2_4>s2_4,s2_5 s2_5>s2_6 s2_6>', 's1_1>'])
  })

  it('marks the segments of a for inside a catch reachable as ESLint does', { meta: { steps: 2342 } }, () => {
    expect(segmentsOf('function f() { try { g0() } catch (e) { for (let i = 0; i < n; i++) { g() } } k() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_8 s2_3>s2_4 s2_4>s2_5,s2_7 s2_5>s2_6 s2_6>s2_4 s2_7>s2_8 s2_8>', 's1_1>'])
  })

  it('marks the segments of an unreachable for update inside a catch reachable as ESLint does', { meta: { steps: 1768 } }, () => {
    expect(segmentsOf('function f() { try { g0() } catch (e) { return; for (;; i++) g() } k() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_8 s2_3>s2_4 s2_4!>s2_6 s2_5!>s2_6 s2_6!>s2_5,s2_7 s2_7!>s2_8 s2_8>', 's1_1>'])
  })

  it('marks the segments of a for...in inside a catch reachable as ESLint does', { meta: { steps: 1932 } }, () => {
    expect(segmentsOf('function f() { try { g0() } catch (e) { for (const k in o) { g() } } k() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_8 s2_3>s2_5 s2_4>s2_6 s2_5>s2_4,s2_7 s2_6>s2_4,s2_7 s2_7>s2_8 s2_8>', 's1_1>'])
  })

  it('marks the segments of an unreachable for...of inside a catch reachable as ESLint does', { meta: { steps: 1789 } }, () => {
    expect(segmentsOf('function f() { try { g0() } catch (e) { return; for (k of o) g() } k() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_9 s2_3>s2_4 s2_4!>s2_6 s2_5!>s2_7 s2_6!>s2_5,s2_8 s2_7!>s2_5,s2_8 s2_8!>s2_9 s2_9>', 's1_1>'])
  })

  it('marks the segments of a do-while that continues inside a catch reachable as ESLint does', { meta: { steps: 1956 } }, () => {
    expect(segmentsOf('function f() { try { g0() } catch (e) { do { if (d) continue; g() } while (c) } k() }')).toEqual([
      's2_10> s2_1>s2_2,s2_3 s2_2>s2_3,s2_10 s2_3>s2_4 s2_4>s2_5,s2_7 s2_5>s2_6,s2_8 s2_6!>s2_7 s2_7>s2_8 s2_8>s2_4,s2_9 s2_9>s2_10',
      's1_1>',
    ])
  })

  it('marks the segments of a return inside a catch reachable as ESLint does', { meta: { steps: 1484 } }, () => {
    expect(segmentsOf('function f() { try { g0() } catch (e) { if (d) return 1 } k() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_7 s2_3>s2_4,s2_6 s2_4>s2_5 s2_5!>s2_6 s2_6>s2_7 s2_7>', 's1_1>'])
  })

  it('marks the segments of a for with no exit inside a catch reachable as ESLint does', { meta: { steps: 1370 } }, () => {
    expect(segmentsOf('function f() { try { g0() } catch (e) { for (;;) {} } k() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_6 s2_3>s2_4 s2_4>s2_4,s2_5 s2_5!>s2_6 s2_6>', 's1_1>'])
  })

  it('marks the segments of a switch of only a default that breaks inside a catch reachable as ESLint does', { meta: { steps: 1461 } }, () => {
    expect(segmentsOf('function f() { try { g0() } catch (e) { switch (y) { default: break } } k() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3,s2_7 s2_3>s2_4,s2_6 s2_4!>s2_6 s2_6>s2_7 s2_7>', 's1_1>'])
  })

  it('marks the segments of a switch of only a default that breaks twice reachable as ESLint does', { meta: { steps: 1442 } }, () => {
    expect(segmentsOf('function f() { switch (y) { default: if (a) break; if (b) break; g() } k() }')).toEqual(['s2_1>s2_2,s2_4 s2_2>s2_3,s2_9 s2_3!>s2_4 s2_4>s2_5,s2_7 s2_5>s2_6,s2_9 s2_6!>s2_7 s2_7>s2_9 s2_9>', 's1_1>'])
  })

  it('marks the segments of a switch with one case and no default reachable as ESLint does', { meta: { steps: 1022 } }, () => {
    expect(segmentsOf('function f() { switch (x) { case 1: g() } h() }')).toEqual(['s2_1>s2_2,s2_3 s2_2>s2_3 s2_3>', 's1_1>'])
  })

  it('marks the segments of a do-while that continues twice reachable as ESLint does', { meta: { steps: 1567 } }, () => {
    expect(segmentsOf('function f() { do { if (a) continue; if (b) continue; g() } while (c) k() }')).toEqual([
      's2_10> s2_1>s2_2 s2_2>s2_3,s2_5 s2_3>s2_4,s2_9 s2_4!>s2_5 s2_5>s2_6,s2_8 s2_6>s2_7,s2_9 s2_7!>s2_8 s2_8>s2_9 s2_9>s2_2,s2_10',
      's1_1>',
    ])
  })

  it('marks the segments of an unlabeled continue inside a labeled loop reachable as ESLint does', { meta: { steps: 1174 } }, () => {
    expect(segmentsOf('function f() { while (x) { a: while (c) { continue } } }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_8 s2_3>s2_4 s2_4>s2_5,s2_7 s2_5>s2_4,s2_6 s2_6!>s2_4 s2_7>s2_2 s2_8>', 's1_1>'])
  })

  it("marks the segments of a continue naming a doubly labeled loop's outer label reachable as ESLint does", { meta: { steps: 1059 } }, () => {
    expect(segmentsOf('function f() { a: b: while (c) { continue a } }')).toEqual(['s2_1>s2_2 s2_2>s2_3,s2_5 s2_3>s2_4 s2_4!>s2_2 s2_5>', 's1_1>'])
  })

  it('marks the segments of a break outside any loop reachable as ESLint does', { meta: { steps: 760 } }, () => {
    expect(segmentsOf('function f() { if (a) break; g() }')).toEqual(['s2_1>s2_2,s2_4 s2_2>s2_3 s2_3!>s2_4 s2_4>', 's1_1>'])
  })

  it('marks the segments of an unlabeled break inside a labeled loop reachable as ESLint does', { meta: { steps: 1890 } }, () => {
    expect(segmentsOf('function f() { a: while (x) { b: while (y) { if (c) break; g() } h() } }')).toEqual(['s2_10> s2_1>s2_2 s2_2>s2_3,s2_10 s2_3>s2_4 s2_4>s2_5,s2_9 s2_5>s2_6,s2_8 s2_6>s2_7,s2_9 s2_7!>s2_8 s2_8>s2_4 s2_9>s2_2', 's1_1>'])
  })

  it('marks the segments of a yield after a return reachable as ESLint does', { meta: { steps: 607 } }, () => {
    expect(segmentsOf('function* f() { return; yield 1 }')).toEqual(['s2_1>s2_2 s2_2!>', 's1_1>'])
  })

  it('marks the segments of a read after a return inside a try reachable as ESLint does', { meta: { steps: 810 } }, () => {
    expect(segmentsOf('function f() { try { return; x } finally {} }')).toEqual(['s2_1>s2_2,s2_4 s2_2!>s2_3,s2_4 s2_3!> s2_4>', 's1_1>'])
  })

  it('marks the segments of a return inside a finally nested in a finally reachable as ESLint does', { meta: { steps: 2065 } }, () => {
    expect(segmentsOf('function f() { try { try { if (z) return 0 } finally { if (d) return 1 } } finally { m() } k() }')).toEqual([
      's2_11>s2_14,s2_19 s2_12>s2_15,s2_19 s2_14!>s2_16 s2_15!>s2_17 s2_16>s2_18,s2_19 s2_17>s2_19 s2_18> s2_19> s2_1>s2_3,s2_5,s2_7 s2_3>s2_4,s2_7 s2_4!>s2_5 s2_5>s2_6,s2_7 s2_6>s2_11,s2_16,s2_19 s2_7>s2_12,s2_17,s2_19',
      's1_1>',
    ])
  })

  it('marks the segments of a switch with a default first inside a finally reachable as ESLint does', { meta: { steps: 1943 } }, () => {
    expect(segmentsOf('function f() { try { g0() } finally { switch (y) { default: g(); case 1: h() } } k() }')).toEqual([
      's2_10>s2_12 s2_11> s2_12> s2_1>s2_2,s2_4 s2_2>s2_3,s2_4 s2_3>s2_7 s2_4>s2_8 s2_5>s2_9 s2_6>s2_10 s2_7>s2_9,s2_5 s2_8>s2_10,s2_6 s2_9>s2_11',
      's1_1>',
    ])
  })

  it('marks the segments of a while inside a finally reachable as ESLint does', { meta: { steps: 1598 } }, () => {
    expect(segmentsOf('function f() { try { g0() } finally { while (c) { g() } } k() }')).toEqual(['s2_10> s2_1>s2_2,s2_4 s2_2>s2_3,s2_4 s2_3>s2_5 s2_4>s2_6 s2_5>s2_7,s2_9 s2_6>s2_8,s2_10 s2_7>s2_5 s2_8>s2_6 s2_9>', 's1_1>'])
  })

  it('marks the segments of an unreachable for update reachable as ESLint does', { meta: { steps: 792 } }, () => {
    expect(segmentsOf('function f() { return; for (;; i++) {} }')).toEqual(['s2_1>s2_2 s2_2!>s2_4 s2_3!>s2_4 s2_4!>s2_3,s2_5 s2_5!>', 's1_1>'])
  })
})

describe('segment loops', () => {
  it('loops a for whose body returns back as ESLint does', { meta: { steps: 612 } }, () => {
    expect(loopsOf('function f() { for (;;) { return } }')).toEqual(['', ''])
  })

  it('loops a labeled for as it loops the same for unlabeled', { meta: { steps: 1366 } }, () => {
    expect(loopsOf('function f() { a: for (;;) { return } }')).toEqual(loopsOf('function f() { for (;;) { return } }'))
  })

  describe(
    'codePathWalker',
    {
      meta: {
        justifies: [
          {
            id: 'crush|src/graph/cfg/code-paths/analyzer.ts|codePathWalker.endCodePath|0|ended',
            basis: 'f853d469f7f8e688b77a767375c5e2ec53ad923b4d66019af1ea6fb5feb1504e',
            reason: 'only the module has no path around it, and it ends last, so nothing reads the path open after it',
          },
          {
            id: 'behavior|src/graph/cfg/code-paths/analyzer.ts|labelOf|0|null',
            basis: 'bd56c215b3d0b2cf28ad88f2a146a0cf845e29e6770eb8b46f8c606743c2bc86',
            reason: 'a label is only compared with the name a jump gives, which a value that is no name never equals',
          },
          {
            id: 'tell|src/graph/cfg/code-paths/analyzer.ts|codePathWalker.enterNode|0|false',
            basis: '686f4cd6645d3e28450963d3dd1300d62ba14dd9bc5abc98efb40079e4c6c8da',
            reason: 'only the logical kinds read whether a choice forks as its result, and this one is a test',
          },
          {
            id: "crush|src/graph/cfg/code-paths/analyzer.ts|constantOf|0|node.type === 'Literal'",
            basis: 'a6779cdd32af39000f9257db97a006f046b879ae4a92a9581cadb603adadc950',
            reason: 'no other expression has a value, so its test reads as false, and readers ask only whether a test is true',
          },
          {
            id: 'crush|src/graph/cfg/code-paths/analyzer.ts|codePathWalker.exitNode|0|null',
            basis: 'a94332dede244ffd6eaa81c1f53ec732832c14219445c61bfc4a7b1338e93d8c',
            reason: 'a label is only tested for being there, where undefined and null agree',
          },
          {
            id: 'crush|src/graph/cfg/code-paths/analyzer.ts|codePathWalker.exitNode|1|null',
            basis: '15f0bf78142cd7e18ebcd4310d4efc96f79b256e13bc56134026f5110c6d9051',
            reason: 'a label is only tested for being there, where undefined and null agree',
          },
        ],
      },
    },
    () => {
      it('lists a logical expression where its left side runs', { meta: { steps: 401 } }, () => {
        const graph = graphsOf('a && b').find(({ root }) => root.type === 'Program')
        const held = graph?.segments.find(({ nodes }) => nodes.some(({ type }) => type === 'LogicalExpression'))
        expect(held?.id).toBe(graph?.initial)
      })

      it('draws a loop only between reachable segments, a for-in after a return drawing none', { meta: { steps: 1454 } }, () => {
        const graph = graphsOf('function* f() { try {} catch ({ }) { return; for (k in (a)) switch (a) { case f: } } }').find(({ root }) => root.type === 'FunctionDeclaration')
        const reachable = new Set(graph?.segments.filter((segment) => segment.reachable).map(({ id }) => id))
        const drawn = graph?.segments.flatMap(({ id, loops }) => loops.flatMap((to) => [id, to]))
        expect(drawn?.filter((id) => !reachable.has(id))).toEqual([])
      })

      it('lists no node in the empty segment after a return', { meta: { steps: 763 } }, () => {
        const graph = graphsOf('function f() { if (a) return; b() }').find(({ root }) => root.type === 'FunctionDeclaration')
        expect(graph?.segments.filter(({ reachable }) => !reachable).map(({ nodes }) => nodes)).toEqual([[]])
      })
    },
  )

  describe(
    'codePathWalker.forwardCurrentToHead',
    {
      meta: {
        justifies: [
          {
            id: 'crush|src/graph/cfg/code-paths/analyzer.ts|codePathWalker.forwardCurrentToHead|1|head === current',
            basis: 'fb8531f5d097e08dbca7652bd837de9c4a856a30480e739c9b1c9f591c277fb7',
            reason: 'a head that is the current array ends and starts no segment, so leaving out this return only runs both loops for nothing; it is a speed-only shortcut, which no test can tell apart',
          },
        ],
      },
    },
    () => {
      it('loops a for with no exit back as ESLint does', { meta: { steps: 522 } }, () => {
        expect(loopsOf('function f() { for (;;) {} }')).toEqual(['s2_2>s2_2', ''])
      })
    },
  )

  it('loops a switch whose case and default both return back as ESLint does', { meta: { steps: 1041 } }, () => {
    expect(loopsOf('function f() { switch (x) { case 1: return 1; default: return 2 } }')).toEqual(['', ''])
  })
})

describe('node exits', () => {
  it('leaves each node of an &&= assignment in the segments ESLint does', { meta: { steps: 637 } }, () => {
    expect(exitsOf('function f() { a &&= b }')).toEqual('Identifier:s2_1 Identifier:s2_1 Identifier:s2_2 AssignmentExpression:s2_3 ExpressionStatement:s2_3 BlockStatement:s2_3 FunctionDeclaration:s2_3 Program:s1_1')
  })

  it('leaves each node of a switch case with no body in the segments ESLint does', { meta: { steps: 605 } }, () => {
    expect(exitsOf('function f() { switch (x) { case 1: } }')).toEqual('Identifier:s2_1 Identifier:s2_1 Literal:s2_1 SwitchCase:s2_1 SwitchStatement:s2_3 BlockStatement:s2_3 FunctionDeclaration:s2_3 Program:s1_1')
  })

  it('leaves each node of a break out of a doubly labeled block in the segments ESLint does', { meta: { steps: 856 } }, () => {
    expect(exitsOf('function f() { a: b: { break a } }')).toEqual(
      'Identifier:s2_1 Identifier:s2_1 Identifier:s2_1 Identifier:s2_1 BreakStatement:s2_1 BlockStatement:s2_2 LabeledStatement:s2_2 LabeledStatement:s2_3 BlockStatement:s2_3 FunctionDeclaration:s2_3 Program:s1_1',
    )
  })

  it('leaves each node of a continue of a doubly labeled loop in the segments ESLint does', { meta: { steps: 1059 } }, () => {
    expect(exitsOf('function f() { a: b: while (c) { continue a } }')).toEqual(
      'Identifier:s2_1 Identifier:s2_1 Identifier:s2_1 Identifier:s2_2 Identifier:s2_3 ContinueStatement:s2_3 BlockStatement:s2_4 WhileStatement:s2_5 LabeledStatement:s2_5 LabeledStatement:s2_5 BlockStatement:s2_5 FunctionDeclaration:s2_5 Program:s1_1',
    )
  })

  it('leaves each node of a returned optional call with no arguments in the segments ESLint does', { meta: { steps: 626 } }, () => {
    expect(exitsOf('function f() { return a?.() }')).toEqual('Identifier:s2_1 Identifier:s2_1 CallExpression:s2_1 ChainExpression:s2_3 ReturnStatement:s2_3 BlockStatement:s2_4 FunctionDeclaration:s2_4 Program:s1_1')
  })

  it('leaves each node of a throw after a throw in the segments ESLint does', { meta: { steps: 603 } }, () => {
    expect(exitsOf('function f() { throw 1; throw 2 }')).toEqual('Identifier:s2_1 Literal:s2_1 ThrowStatement:s2_1 Literal:s2_2 ThrowStatement:s2_2 BlockStatement:s2_2 FunctionDeclaration:s2_2 Program:s1_1')
  })

  it('leaves each node of a destructured default in the segments ESLint does', { meta: { steps: 886 } }, () => {
    expect(exitsOf('function f() { const [a = 1] = b }')).toEqual(
      'Identifier:s2_1 Identifier:s2_1 Literal:s2_2 AssignmentPattern:s2_3 ArrayPattern:s2_3 Identifier:s2_3 VariableDeclarator:s2_3 VariableDeclaration:s2_3 BlockStatement:s2_3 FunctionDeclaration:s2_3 Program:s1_1',
    )
  })

  it('leaves each node of a switch case that returns in the segments ESLint does', { meta: { steps: 910 } }, () => {
    expect(exitsOf('function f() { switch (x) { case 1: return; } g() }')).toEqual(
      'Identifier:s2_1 Identifier:s2_1 Literal:s2_1 ReturnStatement:s2_2 SwitchCase:s2_3 SwitchStatement:s2_4 Identifier:s2_4 CallExpression:s2_4 ExpressionStatement:s2_4 BlockStatement:s2_4 FunctionDeclaration:s2_4 Program:s1_1',
    )
  })

  it('leaves each node of a read after a return inside a try with only a finally in the segments ESLint does', { meta: { steps: 810 } }, () => {
    expect(exitsOf('function f() { try { return; x } finally {} }')).toEqual(
      'Identifier:s2_1 ReturnStatement:s2_1 Identifier:s2_2 ExpressionStatement:s2_2 BlockStatement:s2_2 BlockStatement:s2_3,s2_4 TryStatement:s2_3 BlockStatement:s2_3 FunctionDeclaration:s2_3 Program:s1_1',
    )
  })
})

describe('segment nodes', () => {
  it('lists the nodes of an optional call in the segments ESLint does', { meta: { steps: 517 } }, () => {
    expect(nodesOf('a?.b()')).toEqual(['s1_1:Program,ExpressionStatement,ChainExpression,CallExpression,MemberExpression,Identifier s1_2:Identifier s1_3:'])
  })

  it('lists the nodes of a labeled block broken out of in the segments ESLint does', { meta: { steps: 854 } }, () => {
    expect(nodesOf('a: { if (c) break a; g() }')).toEqual(['s1_1:Program,LabeledStatement,Identifier,BlockStatement,IfStatement,Identifier s1_2:BreakStatement,Identifier s1_3: s1_4:ExpressionStatement,CallExpression,Identifier s1_5:'])
  })

  it('lists the nodes of an &&= assignment in the segments ESLint does', { meta: { steps: 410 } }, () => {
    expect(nodesOf('a &&= b')).toEqual(['s1_1:Program,ExpressionStatement,AssignmentExpression,Identifier s1_2:Identifier s1_3:'])
  })

  it('lists the nodes of an empty switch in the segments ESLint does', { meta: { steps: 201 } }, () => {
    expect(nodesOf('switch (x) {}')).toEqual(['s1_1:Program,SwitchStatement,Identifier'])
  })

  it('lists the nodes of a class field initializer in the segments ESLint does', { meta: { steps: 544 } }, () => {
    expect(nodesOf('class A { x = 1 }')).toEqual(['s2_1:Literal', 's1_1:Program,ClassDeclaration,Identifier,ClassBody,PropertyDefinition,Identifier,Literal'])
  })

  it("lists an object property's value in the one segment of its module, as ESLint does", { meta: { steps: 558 } }, () => {
    expect(nodesOf('x = { a: 1 }')).toEqual(['s1_1:Program,ExpressionStatement,AssignmentExpression,Identifier,ObjectExpression,Property,Identifier,Literal'])
  })

  it('lists the nodes of a read inside a try in the segments ESLint does', { meta: { steps: 657 } }, () => {
    expect(nodesOf('try { x } catch (e) {}')).toEqual(['s1_1:Program,TryStatement,BlockStatement,ExpressionStatement,Identifier s1_2: s1_3:CatchClause,Identifier,BlockStatement s1_4:'])
  })
})

describe('walk order', () => {
  it('keeps the error of leaving a node whose choice it never entered', { meta: { steps: 68 } }, () => {
    const { program } = parsedOf('if (a) b', `fresh-${parses++}.js`)
    const walker = codePathWalker(program)
    walker.enter(program, program)
    walker.exit(itemAt(program.body, 0), program)
    expect(walker.faults.error?.message).toBe('no choice open')
  })
})
