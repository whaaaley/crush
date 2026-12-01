import { describe, expect, it } from 'vite-plus/test'
import { visitorKeys } from 'oxc-parser'
import { type Node } from '../../../utils/ast.ts'
import { parsedOf } from '../../../utils/ast.testing.ts'
import { resolvedOf, type Scope, scopeWalker } from './scopes.ts'

let parses = 0

const isNode = (value: unknown): value is Node => Boolean(value)

const walkedOf = (source: string, extension: string): Scope[] => {
  const { program } = parsedOf(source, `fresh-${parses++}.${extension}`)
  const walker = scopeWalker(program)
  const visit = (node: Node, parent: Node, key: string): void => {
    walker.enter(node, parent, key, true)
    for (const childKey of visitorKeys[node.type] ?? []) {
      const value: unknown = Reflect.get(node, childKey)
      for (const child of Array.isArray(value) ? value : [value]) {
        if (isNode(child)) visit(child, node, childKey)
      }
    }

    walker.exit(node, parent, key)
  }

  visit(program, program, program.type)
  return walker.scopes
}

const scopesOf = (source: string, extension: string): string[] => {
  return walkedOf(source, extension).map((scope) => {
    const references = scope.references.map((reference) => {
      const variable = resolvedOf(reference)
      const [definition] = variable?.defs ?? []
      const target = definition ? `${definition.type}@${definition.name.start}` : '-'
      return `${'name' in reference.identifier ? reference.identifier.name : ''}${reference.isRead ? 'R' : ''}${reference.isWrite ? 'W' : ''}@${reference.identifier.start}>${target}`
    })
    return [scope.type, ...references].join(' ')
  })
}

describe('fixtures', () => {
  it('var hoisting into the function scope', { meta: { steps: 540 } }, () => {
    expect(scopesOf('function f() { { var a = 1 } return a }', 'ts')).toEqual(['global', 'module', 'function aR@36>Variable@21', 'block aW@21>Variable@21'])
  })

  it('let in a block shadowing an outer let', { meta: { steps: 685 } }, () => {
    expect(scopesOf('let a = 1; { let a = 2; a } a', 'ts')).toEqual(['global', 'module aW@4>Variable@4 aR@28>Variable@4', 'block aW@17>Variable@17 aR@24>Variable@17'])
  })

  it('a default reading a body declaration resolves outside', { meta: { steps: 760 } }, () => {
    expect(scopesOf('const x = 1; function f(a = x) { const x = 2; return a }', 'ts')).toEqual(['global', 'module xW@6>Variable@6', 'function aW@24>Parameter@24 xR@28>Variable@6 xW@39>Variable@39 aR@53>Parameter@24'])
  })

  it('destructuring defaults write before the init', { meta: { steps: 680 } }, () => {
    expect(scopesOf('const { a = 1, b: [c = a] = [] } = o', 'ts')).toEqual(['global', 'module aW@8>Variable@8 aW@8>Variable@8 cW@19>Variable@19 cW@19>Variable@19 cW@19>Variable@19 aR@23>Variable@8 oR@35>-'])
  })

  it('a computed key in a pattern is read after its names', { meta: { steps: 510 } }, () => {
    expect(scopesOf('const { [k]: v, w = v } = o', 'ts')).toEqual(['global', 'module vW@13>Variable@13 wW@16>Variable@16 wW@16>Variable@16 kR@9>- vR@20>Variable@13 oR@26>-'])
  })

  it('compound and logical assignment read and write', { meta: { steps: 745 } }, () => {
    expect(scopesOf('let a = 0; a += 1; a ||= 2; a++', 'ts')).toEqual(['global', 'module aW@4>Variable@4 aRW@11>Variable@4 aRW@19>Variable@4 aRW@28>Variable@4'])
  })

  it('assignment to a member reads its object', { meta: { steps: 988 } }, () => {
    expect(scopesOf('o.p = 1; o[k] = 2; [o.q, r] = s', 'ts')).toEqual(['global', 'module oR@0>- oR@9>- kR@11>- rW@25>- oR@20>- sR@30>-'])
  })

  it('for-of and for-in declarations write from the right', { meta: { steps: 1197 } }, () => {
    expect(scopesOf('for (const [k, v] of m) k; for (let i in o) i; for (x of y) x', 'ts')).toEqual([
      'global',
      'module xW@52>- yR@57>- xR@60>-',
      'for kW@12>Variable@12 vW@15>Variable@15 mR@21>- kR@24>Variable@12',
      'for iW@36>Variable@36 oR@41>- iR@44>Variable@36',
    ])
  })

  it('a classic for loop opens a scope for let', { meta: { steps: 685 } }, () => {
    expect(scopesOf('for (let i = 0; i < 3; i++) i', 'ts')).toEqual(['global', 'module', 'for iW@9>Variable@9 iR@16>Variable@9 iRW@23>Variable@9 iR@28>Variable@9'])
  })

  it('catch binds its parameter in its own scope', { meta: { steps: 805 } }, () => {
    expect(scopesOf('try { f() } catch ({ message: m = d }) { m }', 'ts')).toEqual(['global', 'module', 'block fR@6>-', 'catch mW@30>CatchClause@30 dR@34>-', 'block mR@41>CatchClause@30'])
  })

  it('class names bind outside and inside', { meta: { steps: 1121 } }, () => {
    expect(scopesOf('class A extends B { static s = A; m() { return A } } const C = class D { n = D }', 'ts')).toEqual([
      'global',
      'module CW@59>Variable@59',
      'class BR@16>-',
      'class-field-initializer AR@31>ClassName@6',
      'function AR@47>ClassName@6',
      'class',
      'class-field-initializer DR@77>ClassName@69',
    ])
  })

  it('a named function expression sees its own name', { meta: { steps: 418 } }, () => {
    expect(scopesOf('const f = function g() { return g }', 'ts')).toEqual(['global', 'module fW@6>Variable@6', 'function-expression-name', 'function gR@32>FunctionName@19'])
  })

  it('arguments resolves only in plain functions', { meta: { steps: 543 } }, () => {
    expect(scopesOf('function f() { return arguments } const g = () => arguments', 'ts')).toEqual(['global', 'module gW@40>Variable@40', 'function argumentsR@22>-', 'function argumentsR@50>-'])
  })

  it('switch cases share one scope after the discriminant', { meta: { steps: 737 } }, () => {
    expect(scopesOf('switch (x) { case 1: let y = x; break; default: y }', 'ts')).toEqual(['global', 'module xR@8>-', 'switch yW@25>Variable@25 xR@29>- yR@48>Variable@25'])
  })

  it('labels, breaks and member names are no references', { meta: { steps: 550 } }, () => {
    expect(scopesOf('outer: for (;;) { o.label; break outer }', 'ts')).toEqual(['global', 'module', 'block oR@18>-'])
  })

  it('imports bind, exports read their locals', { meta: { steps: 1018 } }, () => {
    expect(scopesOf("import d, { a as b } from 'm'; import * as ns from 'n'; export { b as c }; export default d; export const e = ns", 'ts')).toEqual([
      'global',
      'module bR@65>ImportBinding@17 dR@90>ImportBinding@7 eW@106>Variable@106 nsR@110>ImportBinding@43',
    ])
  })

  it('an export from another module reads nothing', { meta: { steps: 305 } }, () => {
    expect(scopesOf("export { a } from 'm'; export * from 'n'", 'ts')).toEqual(['global', 'module'])
  })

  it('static blocks and field initializers are variable scopes', { meta: { steps: 770 } }, () => {
    expect(scopesOf('let z = 0; class K { x = z; static { z = 1 } }', 'ts')).toEqual(['global', 'module zW@4>Variable@4', 'class', 'class-field-initializer zR@25>Variable@4', 'class-static-block zW@37>Variable@4'])
  })

  it('type annotations and type-only declarations read type names', { meta: { steps: 1286 } }, () => {
    expect(scopesOf('type T = U; interface I { p: T } const v: T = w as T', 'ts')).toEqual(['global', 'module TR@5>- UR@9>- IR@22>- pR@26>- TR@29>- vW@39>Variable@39 wR@46>- TR@51>-'])
  })

  it('an enum reads its own members', { meta: { steps: 583 } }, () => {
    expect(scopesOf('enum E { A, B = A }', 'ts')).toEqual(['global', 'module ER@5>- AR@9>- BR@12>- AR@16>-'])
  })

  it('a parameter property binds its parameter', { meta: { steps: 590 } }, () => {
    expect(scopesOf('class P { constructor(private x: number, y = x) {} }', 'ts')).toEqual(['global', 'module', 'class', 'function yW@41>Parameter@41 xR@45>Parameter@30'])
  })

  it('update of a member reads it', { meta: { steps: 552 } }, () => {
    expect(scopesOf('o.n++; --o[k]', 'ts')).toEqual(['global', 'module oR@0>- oR@9>- kR@11>-'])
  })

  it('optional chains and calls read their parts', { meta: { steps: 533 } }, () => {
    expect(scopesOf('a?.b?.(c)?.[d]', 'ts')).toEqual(['global', 'module aR@0>- cR@7>- dR@12>-'])
  })

  it('a nested arrow default makes its own scope', { meta: { steps: 608 } }, () => {
    expect(scopesOf('function f(a = (b = a) => b) { return a }', 'ts')).toEqual(['global', 'module', 'function aW@11>Parameter@11 aR@38>Parameter@11', 'function bW@16>Parameter@16 aR@20>Parameter@11 bR@26>Parameter@16'])
  })

  it('a for-of over an assignment pattern with defaults', { meta: { steps: 527 } }, () => {
    expect(scopesOf('for ({ a = b } of c) a', 'ts')).toEqual(['global', 'module aW@7>- aW@7>- bR@11>- cR@18>- aR@21>-'])
  })

  it('this and super are no references', { meta: { steps: 810 } }, () => {
    expect(scopesOf('class Q extends R { m() { return this.x + super.y } }', 'ts')).toEqual(['global', 'module', 'class RR@16>-', 'function'])
  })

  it('meta properties and private names are no references', { meta: { steps: 900 } }, () => {
    expect(scopesOf('class S { #p = 1; m() { return new.target ?? this.#p } }', 'ts')).toEqual(['global', 'module', 'class', 'class-field-initializer', 'function'])
  })

  it('a declare statement still declares', { meta: { steps: 318 } }, () => {
    expect(scopesOf('declare const g: number; g', 'ts')).toEqual(['global', 'module gR@25>Variable@14'])
  })

  it("ESLint's code-path fixture assignment--do-while-and.js scopes as eslint-scope does", { meta: { steps: 517 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_4;\ns1_3->s1_4->final;\n*/\ndo {\n    foo();\n} while (a &&= b);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nDoWhileStatement:enter"];\n    s1_2[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_4;\n    s1_3->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@97>- bR@103>-', 'block fooR@81>-'])
  })

  it("ESLint's code-path fixture assignment--do-while-or.js scopes as eslint-scope does", { meta: { steps: 517 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_2;\ns1_3->s1_4->final;\n*/\ndo {\n    foo();\n} while (a ||= b);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nDoWhileStatement:enter"];\n    s1_2[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_2;\n    s1_3->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@97>- bR@103>-', 'block fooR@81>-'])
  })

  it("ESLint's code-path fixture assignment--do-while-qq.js scopes as eslint-scope does", { meta: { steps: 517 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_2;\ns1_3->s1_4;\ns1_2->s1_4->final;\n*/\ndo {\n    foo();\n} while (a ??= b);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nDoWhileStatement:enter"];\n    s1_2[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_2;\n    s1_3->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@109>- bR@115>-', 'block fooR@93>-'])
  })

  it("ESLint's code-path fixture assignment--for-and-1.js scopes as eslint-scope does", { meta: { steps: 670 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\ns1_3->s1_6->final;\n*/\nfor (init; a &&= b; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nForStatement:enter\\nIdentifier (init)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="Identifier (update)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\n    s1_3->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@89>- aRW@95>- bR@101>- updateR@104>-', 'block fooR@118>-'])
  })

  it("ESLint's code-path fixture assignment--for-and-2.js scopes as eslint-scope does", { meta: { steps: 594 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;\n*/\nfor (init; a &&= b;) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nForStatement:enter\\nIdentifier (init)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@83>- aRW@89>- bR@95>-', 'block fooR@105>-'])
  })

  it("ESLint's code-path fixture assignment--for-or-1.js scopes as eslint-scope does", { meta: { steps: 670 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_6->final;\n*/\nfor (init; a ||= b; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nForStatement:enter\\nIdentifier (init)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="Identifier (update)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\n    s1_3->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@89>- aRW@95>- bR@101>- updateR@104>-', 'block fooR@118>-'])
  })

  it("ESLint's code-path fixture assignment--for-or-2.js scopes as eslint-scope does", { meta: { steps: 594 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5->final;\n*/\nfor (init; a ||= b;) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nForStatement:enter\\nIdentifier (init)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@83>- aRW@89>- bR@95>-', 'block fooR@105>-'])
  })

  it("ESLint's code-path fixture assignment--for-qq-1.js scopes as eslint-scope does", { meta: { steps: 670 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_6;\ns1_2->s1_6->final;\n*/\nfor (init; a ??= b; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nForStatement:enter\\nIdentifier (init)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="Identifier (update)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\n    s1_3->s1_6;\n    s1_2->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@101>- aRW@107>- bR@113>- updateR@116>-', 'block fooR@130>-'])
  })

  it("ESLint's code-path fixture assignment--for-qq-2.js scopes as eslint-scope does", { meta: { steps: 594 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5;\ns1_2->s1_5->final;\n*/\nfor (init; a ??= b;) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nForStatement:enter\\nIdentifier (init)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5;\n    s1_2->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@95>- aRW@101>- bR@107>-', 'block fooR@117>-'])
  })

  it("ESLint's code-path fixture assignment--if-and-1.js scopes as eslint-scope does", { meta: { steps: 517 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\nif (a &&= b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@82>- bR@88>-', 'block fooR@97>-'])
  })

  it("ESLint's code-path fixture assignment--if-and-2.js scopes as eslint-scope does", { meta: { steps: 790 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_4->s1_5;\ns1_2->s1_4;\ns1_5->final;\n*/\nif (a &&= b) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5;\n    s1_1->s1_4->s1_5;\n    s1_2->s1_4;\n    s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@94>- bR@100>-', 'block fooR@109>-', 'block barR@129>-'])
  })

  it("ESLint's code-path fixture assignment--if-and-3.js scopes as eslint-scope does", { meta: { steps: 1217 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_8->s1_9;\ns1_2->s1_8;\ns1_3->s1_8;\ns1_4->s1_6->s1_7;\ns1_9->final;\n*/\nif ((a &&= b) && c) {\n    d ? foo() : bar();\n} else {\n    baz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nConditionalExpression:enter\\nIdentifier (d)"];\n    s1_5[label="CallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit"];\n    s1_7[label="ConditionalExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_8[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (baz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="CallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\n    s1_1->s1_8->s1_9;\n    s1_2->s1_8;\n    s1_3->s1_8;\n    s1_4->s1_6->s1_7;\n    s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@143>- bR@149>- cR@155>-', 'block dR@164>- fooR@168>- barR@176>-', 'block bazR@196>-'])
  })

  it("ESLint's code-path fixture assignment--if-or-1.js scopes as eslint-scope does", { meta: { steps: 517 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;\n*/\nif (a ||= b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@82>- bR@88>-', 'block fooR@97>-'])
  })

  it("ESLint's code-path fixture assignment--if-or-2.js scopes as eslint-scope does", { meta: { steps: 790 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_3;\ns1_2->s1_4->s1_5->final;\n*/\nif (a ||= b) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5;\n    s1_1->s1_3;\n    s1_2->s1_4->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@88>- bR@94>-', 'block fooR@103>-', 'block barR@123>-'])
  })

  it("ESLint's code-path fixture assignment--if-or-3.js scopes as eslint-scope does", { meta: { steps: 1217 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_4;\ns1_2->s1_4;\ns1_3->s1_8->s1_9;\ns1_4->s1_6->s1_7;\ns1_9->final;\n*/\nif ((a ||= b) || c) {\n    d ? foo() : bar();\n} else {\n    baz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nConditionalExpression:enter\\nIdentifier (d)"];\n    s1_5[label="CallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit"];\n    s1_7[label="ConditionalExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_8[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (baz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="CallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\n    s1_1->s1_4;\n    s1_2->s1_4;\n    s1_3->s1_8->s1_9;\n    s1_4->s1_6->s1_7;\n    s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@143>- bR@149>- cR@155>-', 'block dR@164>- fooR@168>- barR@176>-', 'block bazR@196>-'])
  })

  it("ESLint's code-path fixture assignment--if-qq-1.js scopes as eslint-scope does", { meta: { steps: 517 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;\n*/\nif (a ??= b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_1->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@94>- bR@100>-', 'block fooR@109>-'])
  })

  it("ESLint's code-path fixture assignment--if-qq-2.js scopes as eslint-scope does", { meta: { steps: 790 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_3;\ns1_2->s1_4->s1_5;\ns1_1->s1_4;\ns1_5->final;\n*/\nif (a ??= b) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5;\n    s1_1->s1_3;\n    s1_2->s1_4->s1_5;\n    s1_1->s1_4;\n    s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@106>- bR@112>-', 'block fooR@121>-', 'block barR@141>-'])
  })

  it("ESLint's code-path fixture assignment--logical-and-1.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na &&= b && c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bR@84>- cR@89>-'])
  })

  it("ESLint's code-path fixture assignment--logical-and-2.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na &&= b || c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bR@84>- cR@89>-'])
  })

  it("ESLint's code-path fixture assignment--logical-and-3.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na &&= b ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bR@84>- cR@89>-'])
  })

  it("ESLint's code-path fixture assignment--logical-or-1.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ||= b && c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bR@84>- cR@89>-'])
  })

  it("ESLint's code-path fixture assignment--logical-or-2.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ||= b || c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bR@84>- cR@89>-'])
  })

  it("ESLint's code-path fixture assignment--logical-or-3.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ||= b ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bR@84>- cR@89>-'])
  })

  it("ESLint's code-path fixture assignment--logical-qq-1.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ??= b && c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bR@84>- cR@89>-'])
  })

  it("ESLint's code-path fixture assignment--logical-qq-2.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ??= b || c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bR@84>- cR@89>-'])
  })

  it("ESLint's code-path fixture assignment--logical-qq-3.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ??= b ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nLogicalExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bR@84>- cR@89>-'])
  })

  it("ESLint's code-path fixture assignment--multi-1.js scopes as eslint-scope does", { meta: { steps: 322 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na &&= b &&= c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nAssignmentExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bRW@84>- cR@90>-'])
  })

  it("ESLint's code-path fixture assignment--multi-10.js scopes as eslint-scope does", { meta: { steps: 976 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_1->s1_3->s1_4->s1_9;\ns1_5->s1_7->s1_8;\ns1_9->final;\n*/\na[b ? c : d] ||= e[f ? g : h] = i;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (a)\\nConditionalExpression:enter\\nIdentifier (b)"];\n    s1_2[label="Identifier (c)"];\n    s1_4[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_5[label="AssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (e)\\nConditionalExpression:enter\\nIdentifier (f)"];\n    s1_6[label="Identifier (g)"];\n    s1_8[label="ConditionalExpression:exit\\nMemberExpression:exit\\nIdentifier (i)\\nAssignmentExpression:exit"];\n    s1_9[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="Identifier (d)"];\n    s1_7[label="Identifier (h)"];\n    initial->s1_1->s1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\n    s1_1->s1_3->s1_4->s1_9;\n    s1_5->s1_7->s1_8;\n    s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@120>- bR@122>- cR@126>- dR@130>- eR@137>- fR@139>- gR@143>- hR@147>- iR@152>-'])
  })

  it("ESLint's code-path fixture assignment--multi-2.js scopes as eslint-scope does", { meta: { steps: 322 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na &&= b ||= c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nAssignmentExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bRW@84>- cR@90>-'])
  })

  it("ESLint's code-path fixture assignment--multi-3.js scopes as eslint-scope does", { meta: { steps: 322 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ||= b ||= c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nAssignmentExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bRW@84>- cR@90>-'])
  })

  it("ESLint's code-path fixture assignment--multi-4.js scopes as eslint-scope does", { meta: { steps: 322 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ||= b ??= c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nAssignmentExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bRW@84>- cR@90>-'])
  })

  it("ESLint's code-path fixture assignment--multi-5.js scopes as eslint-scope does", { meta: { steps: 322 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ??= b ??= c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nAssignmentExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bRW@84>- cR@90>-'])
  })

  it("ESLint's code-path fixture assignment--multi-6.js scopes as eslint-scope does", { meta: { steps: 322 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\na ??= b &&= c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)\\nAssignmentExpression:exit"];\n    s1_4[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@78>- bRW@84>- cR@90>-'])
  })

  it("ESLint's code-path fixture assignment--multi-7.js scopes as eslint-scope does", { meta: { steps: 400 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->final;\n*/\na ??= b ||= c &&= d;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (b)"];\n    s1_3[label="AssignmentExpression:enter\\nIdentifier (c)"];\n    s1_4[label="Identifier (d)\\nAssignmentExpression:exit\\nAssignmentExpression:exit"];\n    s1_5[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@96>- bRW@102>- cRW@108>- dR@114>-'])
  })

  it("ESLint's code-path fixture assignment--multi-8.js scopes as eslint-scope does", { meta: { steps: 326 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->final;\n*/\na = b = c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)\\nAssignmentExpression:enter\\nIdentifier (b)\\nIdentifier (c)\\nAssignmentExpression:exit\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@36>- bW@40>- cR@44>-'])
  })

  it("ESLint's code-path fixture assignment--multi-9.js scopes as eslint-scope does", { meta: { steps: 976 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4->s1_5->s1_7->s1_8->s1_9;\ns1_1->s1_3->s1_4->s1_6->s1_7->s1_9->final;\n*/\na[b ? c : d] = e[f ? g : h] ||= i;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (a)\\nConditionalExpression:enter\\nIdentifier (b)"];\n    s1_2[label="Identifier (c)"];\n    s1_4[label="ConditionalExpression:exit\\nMemberExpression:exit\\nAssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (e)\\nConditionalExpression:enter\\nIdentifier (f)"];\n    s1_5[label="Identifier (g)"];\n    s1_7[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_8[label="Identifier (i)"];\n    s1_9[label="AssignmentExpression:exit\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="Identifier (d)"];\n    s1_6[label="Identifier (h)"];\n    initial->s1_1->s1_2->s1_4->s1_5->s1_7->s1_8->s1_9;\n    s1_1->s1_3->s1_4->s1_6->s1_7->s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@108>- bR@110>- cR@114>- dR@118>- eR@123>- fR@125>- gR@129>- hR@133>- iR@140>-'])
  })

  it("ESLint's code-path fixture assignment--nested-and-1.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\n(a &&= b) && c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@79>- bR@85>- cR@91>-'])
  })

  it("ESLint's code-path fixture assignment--nested-and-2.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;\n*/\n(a &&= b) || c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@79>- bR@85>- cR@91>-'])
  })

  it("ESLint's code-path fixture assignment--nested-and-3.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;\n*/\n(a &&= b) ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_1->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@91>- bR@97>- cR@103>-'])
  })

  it("ESLint's code-path fixture assignment--nested-or-1.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;\n*/\n(a ||= b) && c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@79>- bR@85>- cR@91>-'])
  })

  it("ESLint's code-path fixture assignment--nested-or-2.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\n(a ||= b) || c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@79>- bR@85>- cR@91>-'])
  })

  it("ESLint's code-path fixture assignment--nested-or-3.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\n(a ||= b) ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@79>- bR@85>- cR@91>-'])
  })

  it("ESLint's code-path fixture assignment--nested-qq-1.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;\n*/\n(a ??= b) && c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_1->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@91>- bR@97>- cR@103>-'])
  })

  it("ESLint's code-path fixture assignment--nested-qq-2.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;\n*/\n(a ??= b) || c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_1->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@91>- bR@97>- cR@103>-'])
  })

  it("ESLint's code-path fixture assignment--nested-qq-3.js scopes as eslint-scope does", { meta: { steps: 383 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\n(a ??= b) ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@79>- bR@85>- cR@91>-'])
  })

  it("ESLint's code-path fixture assignment--simple-and-1.js scopes as eslint-scope does", { meta: { steps: 244 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\na &&= b;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@60>- bR@66>-'])
  })

  it("ESLint's code-path fixture assignment--simple-and-2.js scopes as eslint-scope does", { meta: { steps: 459 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6;\ns1_1->s1_6;\ns1_2->s1_4->s1_5;\ns1_6->final;\n*/\na &&= b ? c : d;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="ConditionalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_5[label="ConditionalExpression:exit"];\n    s1_6[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_4[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6;\n    s1_1->s1_6;\n    s1_2->s1_4->s1_5;\n    s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@96>- bR@102>- cR@106>- dR@110>-'])
  })

  it("ESLint's code-path fixture assignment--simple-and-3.js scopes as eslint-scope does", { meta: { steps: 571 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4->s1_5->s1_6;\ns1_1->s1_3->s1_4->s1_6->final;\n*/\na[b ? c : d] &&= e;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (a)\\nConditionalExpression:enter\\nIdentifier (b)"];\n    s1_2[label="Identifier (c)"];\n    s1_4[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_5[label="Identifier (e)"];\n    s1_6[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_4->s1_5->s1_6;\n    s1_1->s1_3->s1_4->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@84>- bR@86>- cR@90>- dR@94>- eR@101>-'])
  })

  it("ESLint's code-path fixture assignment--simple-bitand.js scopes as eslint-scope does", { meta: { steps: 244 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->final;\n*/\na &= b;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)\\nIdentifier (b)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@36>- bR@41>-'])
  })

  it("ESLint's code-path fixture assignment--simple-eq.js scopes as eslint-scope does", { meta: { steps: 246 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->final;\n*/\na = b;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)\\nIdentifier (b)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@36>- bR@40>-'])
  })

  it("ESLint's code-path fixture assignment--simple-or-1.js scopes as eslint-scope does", { meta: { steps: 244 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\na ||= b;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@60>- bR@66>-'])
  })

  it("ESLint's code-path fixture assignment--simple-or-2.js scopes as eslint-scope does", { meta: { steps: 459 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6;\ns1_1->s1_6;\ns1_2->s1_4->s1_5;\ns1_6->final;\n*/\na ||= b ? c : d;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="ConditionalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_5[label="ConditionalExpression:exit"];\n    s1_6[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_4[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6;\n    s1_1->s1_6;\n    s1_2->s1_4->s1_5;\n    s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@96>- bR@102>- cR@106>- dR@110>-'])
  })

  it("ESLint's code-path fixture assignment--simple-or-3.js scopes as eslint-scope does", { meta: { steps: 571 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4->s1_5->s1_6;\ns1_1->s1_3->s1_4->s1_6->final;\n*/\na[b ? c : d] ||= e;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (a)\\nConditionalExpression:enter\\nIdentifier (b)"];\n    s1_2[label="Identifier (c)"];\n    s1_4[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_5[label="Identifier (e)"];\n    s1_6[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_4->s1_5->s1_6;\n    s1_1->s1_3->s1_4->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@84>- bR@86>- cR@90>- dR@94>- eR@101>-'])
  })

  it("ESLint's code-path fixture assignment--simple-plus.js scopes as eslint-scope does", { meta: { steps: 244 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->final;\n*/\na += b;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)\\nIdentifier (b)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@36>- bR@41>-'])
  })

  it("ESLint's code-path fixture assignment--simple-qq-1.js scopes as eslint-scope does", { meta: { steps: 244 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\na ??= b;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@60>- bR@66>-'])
  })

  it("ESLint's code-path fixture assignment--simple-qq-2.js scopes as eslint-scope does", { meta: { steps: 459 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6;\ns1_1->s1_6;\ns1_2->s1_4->s1_5;\ns1_6->final;\n*/\na ??= b ? c : d;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (a)"];\n    s1_2[label="ConditionalExpression:enter\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_5[label="ConditionalExpression:exit"];\n    s1_6[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_4[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6;\n    s1_1->s1_6;\n    s1_2->s1_4->s1_5;\n    s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@96>- bR@102>- cR@106>- dR@110>-'])
  })

  it("ESLint's code-path fixture assignment--simple-qq-3.js scopes as eslint-scope does", { meta: { steps: 571 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4->s1_5->s1_6;\ns1_1->s1_3->s1_4->s1_6->final;\n*/\na[b ? c : d] ??= e;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nIdentifier (a)\\nConditionalExpression:enter\\nIdentifier (b)"];\n    s1_2[label="Identifier (c)"];\n    s1_4[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_5[label="Identifier (e)"];\n    s1_6[label="AssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_4->s1_5->s1_6;\n    s1_1->s1_3->s1_4->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@84>- bR@86>- cR@90>- dR@94>- eR@101>-'])
  })

  it("ESLint's code-path fixture assignment--while-and.js scopes as eslint-scope does", { meta: { steps: 517 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;\n*/\nwhile (a &&= b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nWhileStatement:enter"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@85>- bR@91>-', 'block fooR@100>-'])
  })

  it("ESLint's code-path fixture assignment--while-or.js scopes as eslint-scope does", { meta: { steps: 517 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5->final;\n*/\nwhile (a ||= b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nWhileStatement:enter"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@85>- bR@91>-', 'block fooR@100>-'])
  })

  it("ESLint's code-path fixture assignment--while-qq.js scopes as eslint-scope does", { meta: { steps: 517 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5;\ns1_2->s1_5->final;\n*/\nwhile (a ??= b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nWhileStatement:enter"];\n    s1_2[label="AssignmentExpression:enter\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)\\nAssignmentExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5;\n    s1_2->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aRW@97>- bR@103>-', 'block fooR@112>-'])
  })

  it("ESLint's code-path fixture block-and-break-1.js scopes as eslint-scope does", { meta: { steps: 894 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_4;\ns1_2->s1_5->final;\n*/\n\nA: {\n    if (a) {\n        break A;\n    }\n    foo();\n}\n\nbar();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nBlockStatement\\nIfStatement\\nIdentifier (a)"];\n    s1_2[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_4[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5;\n    s1_1->s1_4;\n    s1_2->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module barR@140>-', 'block aR@98>- fooR@130>-', 'block'])
  })

  it("ESLint's code-path fixture block-and-break-2.js scopes as eslint-scope does", { meta: { steps: 1574 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9;\ns1_1->s1_4;\ns1_2->s1_9;\ns1_4->s1_7;\ns1_5->s1_8;\ns1_9->final;\n*/\n\nA: {\n    B: {\n        if (a) {\n            break A;\n        }\n        if (b) {\n            break B;\n        }\n        foo();\n    }\n    bar();\n}\n\nbaz();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nBlockStatement\\nLabeledStatement\\nIdentifier (B)\\nBlockStatement\\nIfStatement\\nIdentifier (a)"];\n    s1_2[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_4[label="IfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nBreakStatement\\nIdentifier (B)"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_8[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    s1_9[label="ExpressionStatement\\nCallExpression\\nIdentifier (baz)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9;\n    s1_1->s1_4;\n    s1_2->s1_9;\n    s1_4->s1_7;\n    s1_5->s1_8;\n    s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module bazR@284>-', 'block barR@274>-', 'block aR@165>- bR@213>- fooR@257>-', 'block', 'block'])
  })

  it("ESLint's code-path fixture block-and-break-3.js scopes as eslint-scope does", { meta: { steps: 477 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\n\nA: {\n    break A;\n}\n\nbar();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nBlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_2[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_3[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module barR@82>-', 'block'])
  })

  it("ESLint's code-path fixture block-and-break-4.js scopes as eslint-scope does", { meta: { steps: 509 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->final;\n*/\n\nA: foo();\nbar();\n\n/*DOT\ndigraph {\nnode[shape=box,style="rounded,filled",fillcolor=white];\ninitial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\nfinal[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\ns1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\ninitial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module fooR@40>- barR@47>-'])
  })

  it("ESLint's code-path fixture class-fields-init--arrow-function.js scopes as eslint-scope does", { meta: { steps: 397 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s3_1->final;\n*/\n/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\nclass Foo { a = () => b }\n\n/*DOT\ndigraph {\nnode[shape=box,style="rounded,filled",fillcolor=white];\ninitial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\nfinal[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\ns3_1[label="ArrowFunctionExpression:enter\\nIdentifier (b)\\nArrowFunctionExpression:exit"];\ninitial->s3_1->final;\n}\n\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="ArrowFunctionExpression"];\n    initial->s2_1->final;\n}\n\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nPropertyDefinition:enter\\nIdentifier (a)\\nArrowFunctionExpression\\nPropertyDefinition:exit\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'class', 'class-field-initializer', 'function bR@131>-'])
  })

  it("ESLint's code-path fixture class-fields-init--call-expression.js scopes as eslint-scope does", { meta: { steps: 404 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\nclass Foo { a = b() }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="CallExpression:enter\\nIdentifier (b)\\nCallExpression:exit"];\n    initial->s2_1->final;\n}\n\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nPropertyDefinition:enter\\nIdentifier (a)\\nCallExpression\\nPropertyDefinition:exit\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'class', 'class-field-initializer bR@89>-'])
  })

  it("ESLint's code-path fixture class-fields-init--conditional.js scopes as eslint-scope does", { meta: { steps: 576 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->s2_2->s2_4;\ns2_1->s2_3->s2_4->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\n\nclass Foo { a = b ? c : d }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="ConditionalExpression:enter\\nIdentifier (b)"];\n    s2_2[label="Identifier (c)"];\n    s2_4[label="ConditionalExpression:exit"];\n    s2_3[label="Identifier (d)"];\n    initial->s2_1->s2_2->s2_4;\n    s2_1->s2_3->s2_4->final;\n}\n\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nPropertyDefinition:enter\\nIdentifier (a)\\nConditionalExpression\\nPropertyDefinition:exit\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'class', 'class-field-initializer bR@120>- cR@124>- dR@128>-'])
  })

  it("ESLint's code-path fixture class-fields-init--simple.js scopes as eslint-scope does", { meta: { steps: 341 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\nclass Foo {\n    a = b;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="Identifier (b)"];\n    initial->s2_1->final;\n}\n\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nPropertyDefinition:enter\\nIdentifier (a)\\nIdentifier (b)\\nPropertyDefinition:exit\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'class', 'class-field-initializer bR@93>-'])
  })

  it("ESLint's code-path fixture class-static-blocks--between-fields.js scopes as eslint-scope does", { meta: { steps: 1612 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;\n*/\n/*expected\ninitial->s3_1->s3_2->s3_3->s3_4;\ns3_1->s3_4;\ns3_2->s3_4->final;\n*/\n/*expected\ninitial->s4_1->s4_2->s4_3->s4_4->s4_5;\ns4_1->s4_5;\ns4_2->s4_5;\ns4_3->s4_5->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { bar = a || b; static { x || y || z } baz = p || q || r || s; }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="LogicalExpression:enter\\nIdentifier (a)"];\n    s2_2[label="Identifier (b)"];\n    s2_3[label="LogicalExpression:exit"];\n    initial->s2_1->s2_2->s2_3;\n    s2_1->s2_3->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s3_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nIdentifier (x)"];\n    s3_2[label="Identifier (y)\\nLogicalExpression:exit"];\n    s3_3[label="Identifier (z)"];\n    s3_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s3_1->s3_2->s3_3->s3_4;\n    s3_1->s3_4;\n    s3_2->s3_4->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s4_1[label="LogicalExpression:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nIdentifier (p)"];\n    s4_2[label="Identifier (q)\\nLogicalExpression:exit"];\n    s4_3[label="Identifier (r)\\nLogicalExpression:exit"];\n    s4_4[label="Identifier (s)"];\n    s4_5[label="LogicalExpression:exit"];\n    initial->s4_1->s4_2->s4_3->s4_4->s4_5;\n    s4_1->s4_5;\n    s4_2->s4_5;\n    s4_3->s4_5->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nPropertyDefinition:enter\\nIdentifier (bar)\\nLogicalExpression\\nPropertyDefinition:exit\\nStaticBlock\\nPropertyDefinition:enter\\nIdentifier (baz)\\nLogicalExpression\\nPropertyDefinition:exit\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'class', 'class-field-initializer aR@288>- bR@293>-', 'class-static-block xR@305>- yR@310>- zR@315>-', 'class-field-initializer pR@325>- qR@330>- rR@335>- sR@340>-'])
  })

  it("ESLint's code-path fixture class-static-blocks--between-methods.js scopes as eslint-scope does", { meta: { steps: 1944 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;\n*/\n/*expected\ninitial->s3_1->s3_2->s3_3->s3_4;\ns3_1->s3_4;\ns3_2->s3_4->final;\n*/\n/*expected\ninitial->s4_1->s4_2->s4_3->s4_4->s4_5;\ns4_1->s4_5;\ns4_2->s4_5;\ns4_3->s4_5->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { bar () { a || b } static { x || y || z } baz() { p || q || r || s } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionExpression:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nIdentifier (a)"];\n    s2_2[label="Identifier (b)"];\n    s2_3[label="LogicalExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nFunctionExpression:exit"];\n    initial->s2_1->s2_2->s2_3;\n    s2_1->s2_3->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s3_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nIdentifier (x)"];\n    s3_2[label="Identifier (y)\\nLogicalExpression:exit"];\n    s3_3[label="Identifier (z)"];\n    s3_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s3_1->s3_2->s3_3->s3_4;\n    s3_1->s3_4;\n    s3_2->s3_4->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s4_1[label="FunctionExpression:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nIdentifier (p)"];\n    s4_2[label="Identifier (q)\\nLogicalExpression:exit"];\n    s4_3[label="Identifier (r)\\nLogicalExpression:exit"];\n    s4_4[label="Identifier (s)"];\n    s4_5[label="LogicalExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nFunctionExpression:exit"];\n    initial->s4_1->s4_2->s4_3->s4_4->s4_5;\n    s4_1->s4_5;\n    s4_2->s4_5;\n    s4_3->s4_5->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nMethodDefinition:enter\\nIdentifier (bar)\\nFunctionExpression\\nMethodDefinition:exit\\nStaticBlock\\nMethodDefinition:enter\\nIdentifier (baz)\\nFunctionExpression\\nMethodDefinition:exit\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'class', 'function aR@291>- bR@296>-', 'class-static-block xR@309>- yR@314>- zR@319>-', 'function pR@331>- qR@336>- rR@341>- sR@346>-'])
  })

  it("ESLint's code-path fixture class-static-blocks--conditional.js scopes as eslint-scope does", { meta: { steps: 767 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->s2_2->s2_4;\ns2_1->s2_3->s2_4->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static { this.bar = a ? b : c; } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (bar)\\nMemberExpression:exit\\nConditionalExpression:enter\\nIdentifier (a)"];\n    s2_2[label="Identifier (b)"];\n    s2_4[label="ConditionalExpression:exit\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    s2_3[label="Identifier (c)"];\n    initial->s2_1->s2_2->s2_4;\n    s2_1->s2_3->s2_4->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'class', 'class-static-block aR@134>- bR@138>- cR@142>-'])
  })

  it("ESLint's code-path fixture class-static-blocks--empty.js scopes as eslint-scope does", { meta: { steps: 237 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static {} }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'class', 'class-static-block'])
  })

  it("ESLint's code-path fixture class-static-blocks--function-inside.js scopes as eslint-scope does", { meta: { steps: 451 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s3_1->final;\n*/\n/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static { (p) => {} } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s3_1[label="ArrowFunctionExpression:enter\\nIdentifier (p)\\nBlockStatement\\nArrowFunctionExpression:exit"];\n    initial->s3_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nArrowFunctionExpression\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'class', 'class-static-block', 'function'])
  })

  it("ESLint's code-path fixture class-static-blocks--if-else.js scopes as eslint-scope does", { meta: { steps: 1062 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->s2_2->s2_4;\ns2_1->s2_3->s2_4->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static { if (bar) { this.baz = 1; } else { this.qux = 2; } } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock:enter\\nIfStatement:enter\\nIdentifier (bar)"];\n    s2_2[label="BlockStatement:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (baz)\\nMemberExpression:exit\\nLiteral (1)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s2_4[label="IfStatement:exit\\nStaticBlock:exit"];\n    s2_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (qux)\\nMemberExpression:exit\\nLiteral (2)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s2_1->s2_2->s2_4;\n    s2_1->s2_3->s2_4->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'class', 'class-static-block barR@127>-', 'block', 'block'])
  })

  it("ESLint's code-path fixture class-static-blocks--multiple-1.js scopes as eslint-scope does", { meta: { steps: 843 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s3_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static { this.bar = 1; } static { this.baz = 2; } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (bar)\\nMemberExpression:exit\\nLiteral (1)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s3_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (baz)\\nMemberExpression:exit\\nLiteral (2)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s3_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'class', 'class-static-block', 'class-static-block'])
  })

  it("ESLint's code-path fixture class-static-blocks--multiple-2.js scopes as eslint-scope does", { meta: { steps: 1044 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3->s2_4;\ns2_1->s2_4;\ns2_2->s2_4->final;\n*/\n/*expected\ninitial->s3_1->s3_2->s3_3;\ns3_1->s3_3->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static { x || y || z } static { p || q } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nIdentifier (x)"];\n    s2_2[label="Identifier (y)\\nLogicalExpression:exit"];\n    s2_3[label="Identifier (z)"];\n    s2_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s2_1->s2_2->s2_3->s2_4;\n    s2_1->s2_4;\n    s2_2->s2_4->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s3_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nIdentifier (p)"];\n    s3_2[label="Identifier (q)"];\n    s3_3[label="LogicalExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s3_1->s3_2->s3_3;\n    s3_1->s3_3->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'class', 'class-static-block xR@195>- yR@200>- zR@205>-', 'class-static-block pR@218>- qR@223>-'])
  })

  it("ESLint's code-path fixture class-static-blocks--simple.js scopes as eslint-scope does", { meta: { steps: 532 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nclass Foo { static { this.bar = baz; } }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="StaticBlock:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (bar)\\nMemberExpression:exit\\nIdentifier (baz)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nStaticBlock:exit"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nClassDeclaration:enter\\nIdentifier (Foo)\\nClassBody:enter\\nStaticBlock\\nClassBody:exit\\nClassDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'class', 'class-static-block bazR@104>-'])
  })

  it("ESLint's code-path fixture default-params--nest.js scopes as eslint-scope does", { meta: { steps: 731 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3->s2_4->s2_5;\ns2_1->s2_3->s2_5->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nfunction foo({a: {b = 0} = {}}) {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionDeclaration\\nIdentifier (foo)\\nObjectPattern\\nProperty\\nIdentifier (a)\\nAssignmentPattern\\nObjectPattern\\nProperty\\nIdentifier (b)\\nAssignmentPattern\\nIdentifier (b)"];\n    s2_2[label="Literal (0)"];\n    s2_3[label="AssignmentPattern:exit\\nProperty:exit\\nObjectPattern:exit"];\n    s2_4[label="ObjectExpression"];\n    s2_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s2_1->s2_2->s2_3->s2_4->s2_5;\n    s2_1->s2_3->s2_5->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nFunctionDeclaration\\nEmptyStatement"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'function bW@132>Parameter@132 bW@132>Parameter@132 barR@152>-'])
  })

  it("ESLint's code-path fixture default-params--simple.js scopes as eslint-scope does", { meta: { steps: 492 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3;\ns2_1->s2_3->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nfunction foo(a = 0) {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionDeclaration\\nIdentifier (foo)\\nAssignmentPattern\\nIdentifier (a)"];\n    s2_2[label="Literal (0)"];\n    s2_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s2_1->s2_2->s2_3;\n    s2_1->s2_3->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nFunctionDeclaration\\nEmptyStatement"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'function aW@109>Parameter@109 barR@122>-'])
  })

  it("ESLint's code-path fixture do-while--break-always.js scopes as eslint-scope does", { meta: { steps: 502 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_4;\ns1_3->s1_4->final;\n*/\ndo {\n    foo();\n    break;\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nIdentifier (a)"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_4;\n    s1_3->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@108>-', 'block fooR@81>-'])
  })

  it("ESLint's code-path fixture do-while--break-label.js scopes as eslint-scope does", { meta: { steps: 1448 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_3->s1_6;\ns1_4->s1_11;\ns1_6->s1_9;\ns1_7->s1_10->s1_2;\ns1_9->s1_10->s1_11->final;\n*/\nA: do {\n    B: do {\n        if (c) {\n            break A;\n        }\n        if (d) {\n            break B;\n        }\n        foo();\n    } while (b);\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nDoWhileStatement"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_4[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="IfStatement\\nIdentifier (d)"];\n    s1_7[label="BlockStatement\\nBreakStatement\\nIdentifier (B)"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_9[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier (b)"];\n    s1_11[label="DoWhileStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_10[label="Identifier (a)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_3->s1_6;\n    s1_4->s1_11;\n    s1_6->s1_9;\n    s1_7->s1_10->s1_2;\n    s1_9->s1_10->s1_11->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@317>-', 'block bR@304>-', 'block cR@192>- dR@240>- fooR@284>-', 'block', 'block'])
  })

  it("ESLint's code-path fixture do-while--break-nest.js scopes as eslint-scope does", { meta: { steps: 932 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_3->s1_6;\ns1_4->s1_7->s1_2;\ns1_6->s1_7->s1_8->final;\n*/\ndo {\n    do {\n        if (c) {\n            break;\n        }\n        foo();\n    } while (b);\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nDoWhileStatement"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_4[label="BlockStatement\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier (b)"];\n    s1_7[label="Identifier (a)"];\n    s1_8[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_3->s1_6;\n    s1_4->s1_7->s1_2;\n    s1_6->s1_7->s1_8->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@215>-', 'block bR@202>-', 'block cR@140>- fooR@182>-', 'block'])
  })

  it("ESLint's code-path fixture do-while--break-simple.js scopes as eslint-scope does", { meta: { steps: 712 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_5;\ns1_3->s1_6;\ns1_5->s1_6->final;\n*/\ndo {\n    if (b) {\n        break;\n    }\n    foo();\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_3[label="BlockStatement\\nBreakStatement"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_5[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier (a)"];\n    s1_6[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_5;\n    s1_3->s1_6;\n    s1_5->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@155>-', 'block bR@109>- fooR@139>-', 'block'])
  })

  it("ESLint's code-path fixture do-while--continue-always.js scopes as eslint-scope does", { meta: { steps: 502 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4->s1_5->final;\n*/\ndo {\n    foo();\n    continue;\n} while (a)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nContinueStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_4[label="Identifier (a)"];\n    s1_5[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@111>-', 'block fooR@81>-'])
  })

  it("ESLint's code-path fixture do-while--continue-label.js scopes as eslint-scope does", { meta: { steps: 1450 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_3->s1_6;\ns1_4->s1_12->s1_2;\ns1_6->s1_9;\ns1_7->s1_10->s1_11->s1_12->s1_13->final;\n*/\nA: do {\n    B: do {\n        if (c) {\n            continue A;\n        }\n        if (d) {\n            continue B;\n        }\n        foo();\n    } while (b);\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nDoWhileStatement"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_4[label="BlockStatement\\nContinueStatement\\nIdentifier (A)"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="IfStatement\\nIdentifier (d)"];\n    s1_7[label="BlockStatement\\nContinueStatement\\nIdentifier (B)"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_9[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_10[label="Identifier (b)"];\n    s1_12[label="Identifier (a)"];\n    s1_11[label="DoWhileStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    s1_13[label="DoWhileStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_3->s1_6;\n    s1_4->s1_12->s1_2;\n    s1_6->s1_9;\n    s1_7->s1_10->s1_11->s1_12->s1_13->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@331>-', 'block bR@318>-', 'block cR@200>- dR@251>- fooR@298>-', 'block', 'block'])
  })

  it("ESLint's code-path fixture do-while--continue-nest.js scopes as eslint-scope does", { meta: { steps: 932 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_3->s1_6;\ns1_4->s1_7->s1_8->s1_2;\ns1_8->s1_9->final;\n*/\ndo {\n    do {\n        if (c) {\n            continue;\n        }\n        foo();\n    } while (b);\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nDoWhileStatement"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_4[label="BlockStatement\\nContinueStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="Identifier (b)"];\n    s1_8[label="Identifier (a)"];\n    s1_9[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_3->s1_6;\n    s1_4->s1_7->s1_8->s1_2;\n    s1_8->s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@224>-', 'block bR@211>-', 'block cR@146>- fooR@191>-', 'block'])
  })

  it("ESLint's code-path fixture do-while--continue-simple.js scopes as eslint-scope does", { meta: { steps: 712 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_5;\ns1_3->s1_6->s1_7->final;\n*/\ndo {\n    if (b) {\n        continue;\n    }\n    foo();\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_3[label="BlockStatement\\nContinueStatement"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_5[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="Identifier (a)"];\n    s1_7[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_5;\n    s1_3->s1_6->s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@158>-', 'block bR@109>- fooR@142>-', 'block'])
  })

  it("ESLint's code-path fixture do-while--empty.js scopes as eslint-scope does", { meta: { steps: 232 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_2->s1_3->final;\n*/\ndo {\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nIdentifier (a)"];\n    s1_3[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_2->s1_3->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@68>-', 'block'])
  })

  it("ESLint's code-path fixture do-while--simple.js scopes as eslint-scope does", { meta: { steps: 439 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_2->s1_3->final;\n*/\ndo {\n    foo();\n} while (a);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier (a)"];\n    s1_3[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_2->s1_3->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@79>-', 'block fooR@63>-'])
  })

  it("ESLint's code-path fixture for--break-always.js scopes as eslint-scope does", { meta: { steps: 884 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_4->s1_2->s1_6;\ns1_3->s1_6->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    foo();\n    break;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_4->s1_2->s1_6;\n    s1_3->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@93>Variable@93 iR@100>Variable@93 iRW@110>Variable@93', 'block fooR@119>-'])
  })

  it("ESLint's code-path fixture for--break-label.js scopes as eslint-scope does", { meta: { steps: 2222 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_7->s1_5;\ns1_2->s1_15;\ns1_5->s1_14->s1_4->s1_2;\ns1_6->s1_10;\ns1_8->s1_15;\ns1_10->s1_13;\ns1_11->s1_14;\ns1_15->final;\n*/\nA: for (var i = 0; i < 10; ++i) {\n    B: for (var j = 0; j < 10; ++j) {\n        if (c) {\n            break A;\n        }\n        if (d) {\n            break B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (j)\\nLiteral (0)"];\n    s1_5[label="BinaryExpression\\nIdentifier (j)\\nLiteral (10)"];\n    s1_6[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_10[label="IfStatement\\nIdentifier (d)"];\n    s1_11[label="BlockStatement\\nBreakStatement\\nIdentifier (B)"];\n    s1_12[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_13[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="UpdateExpression\\nIdentifier (j)"];\n    s1_15[label="ForStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_14[label="ForStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_7->s1_5;\n    s1_2->s1_15;\n    s1_5->s1_14->s1_4->s1_2;\n    s1_6->s1_10;\n    s1_8->s1_15;\n    s1_10->s1_13;\n    s1_11->s1_14;\n    s1_15->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@223>Variable@223 iR@230>Variable@223 iRW@240>Variable@223', 'block jW@261>Variable@261 jR@268>Variable@261 jRW@278>Variable@261', 'block cR@295>- dR@343>- fooR@387>-', 'block', 'block'])
  })

  it("ESLint's code-path fixture for--break-nest.js scopes as eslint-scope does", { meta: { steps: 1706 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_9->s1_10->s1_7->s1_5;\ns1_2->s1_12;\ns1_5->s1_11->s1_4->s1_2;\ns1_6->s1_10;\ns1_8->s1_11;\ns1_12->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    for (var j = 0; j < 10; ++j) {\n        if (c) {\n            break;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (j)\\nLiteral (0)"];\n    s1_5[label="BinaryExpression\\nIdentifier (j)\\nLiteral (10)"];\n    s1_6[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nBreakStatement"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="UpdateExpression\\nIdentifier (j)"];\n    s1_12[label="ForStatement:exit\\nProgram:exit"];\n    s1_11[label="ForStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_9->s1_10->s1_7->s1_5;\n    s1_2->s1_12;\n    s1_5->s1_11->s1_4->s1_2;\n    s1_6->s1_10;\n    s1_8->s1_11;\n    s1_12->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@171>Variable@171 iR@178>Variable@171 iRW@188>Variable@171', 'block jW@206>Variable@206 jR@213>Variable@206 jRW@223>Variable@206', 'block cR@240>- fooR@282>-', 'block'])
  })

  it("ESLint's code-path fixture for--break-simple-no-test.js scopes as eslint-scope does", { meta: { steps: 898 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_4->s1_5->s1_6->s1_2->s1_3->s1_6;\ns1_4->s1_7->final;\n*/\nfor (var i = 0; ; ++i) {\n    if (b) {\n        break;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_2[label="UpdateExpression\\nIdentifier (i)"];\n    s1_7[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_4->s1_5->s1_6->s1_2->s1_3->s1_6;\n    s1_4->s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@99>Variable@99 iRW@110>Variable@99', 'block bR@123>- fooR@153>-', 'block'])
  })

  it("ESLint's code-path fixture for--break-simple-no-update.js scopes as eslint-scope does", { meta: { steps: 998 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\ns1_3->s1_6;\ns1_4->s1_7->final;\n*/\nfor (var i = 0; i < 10;) {\n    if (b) {\n        break;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\n    s1_3->s1_6;\n    s1_4->s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@111>Variable@111 iR@118>Variable@111', 'block bR@137>- fooR@167>-', 'block'])
  })

  it("ESLint's code-path fixture for--break-simple.js scopes as eslint-scope does", { meta: { steps: 1094 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_4->s1_2->s1_8;\ns1_3->s1_7;\ns1_5->s1_8->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    if (b) {\n        break;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nBreakStatement"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_8[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_4->s1_2->s1_8;\n    s1_3->s1_7;\n    s1_5->s1_8->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@117>Variable@117 iR@124>Variable@117 iRW@134>Variable@117', 'block bR@147>- fooR@177>-', 'block'])
  })

  it("ESLint's code-path fixture for--continue-always.js scopes as eslint-scope does", { meta: { steps: 884 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_6;\ns1_3->s1_5->s1_4;\ns1_6->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    foo();\n    continue;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nContinueStatement"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_6;\n    s1_3->s1_5->s1_4;\n    s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@99>Variable@99 iR@106>Variable@99 iRW@116>Variable@99', 'block fooR@125>-'])
  })

  it("ESLint's code-path fixture for--continue-label.js scopes as eslint-scope does", { meta: { steps: 2224 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_4->s1_2->s1_15;\ns1_5->s1_14->s1_4;\ns1_6->s1_10->s1_11->s1_7->s1_5;\ns1_8->s1_9->s1_10->s1_13->s1_7;\ns1_11->s1_12->s1_13;\ns1_15->final;\n*/\nA: for (var i = 0; i < 10; ++i) {\n    B: for (var i = 0; i < 10; ++i) {\n        if (c) {\n            continue A;\n        }\n        if (d) {\n            continue B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_5[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_6[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nContinueStatement\\nIdentifier (A)"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_15[label="ForStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_14[label="ForStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    s1_10[label="IfStatement\\nIdentifier (d)"];\n    s1_11[label="BlockStatement\\nContinueStatement\\nIdentifier (B)"];\n    s1_7[label="UpdateExpression\\nIdentifier (i)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_13[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_12[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_4->s1_2->s1_15;\n    s1_5->s1_14->s1_4;\n    s1_6->s1_10->s1_11->s1_7->s1_5;\n    s1_8->s1_9->s1_10->s1_13->s1_7;\n    s1_11->s1_12->s1_13;\n    s1_15->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@208>Variable@208 iR@215>Variable@208 iRW@225>Variable@208', 'block iW@246>Variable@208 iR@253>Variable@208 iRW@263>Variable@208', 'block cR@280>- dR@331>- fooR@378>-', 'block', 'block'])
  })

  it("ESLint's code-path fixture for--continue-nest.js scopes as eslint-scope does", { meta: { steps: 1706 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_7->s1_5;\ns1_2->s1_12;\ns1_5->s1_11->s1_4->s1_2;\ns1_6->s1_10->s1_7;\ns1_8->s1_9->s1_10;\ns1_12->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    for (var i = 0; i < 10; ++i) {\n        if (c) {\n            continue;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_5[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_6[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nContinueStatement"];\n    s1_7[label="UpdateExpression\\nIdentifier (i)"];\n    s1_12[label="ForStatement:exit\\nProgram:exit"];\n    s1_11[label="ForStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_8->s1_7->s1_5;\n    s1_2->s1_12;\n    s1_5->s1_11->s1_4->s1_2;\n    s1_6->s1_10->s1_7;\n    s1_8->s1_9->s1_10;\n    s1_12->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@170>Variable@170 iR@177>Variable@170 iRW@187>Variable@170', 'block iW@205>Variable@170 iR@212>Variable@170 iRW@222>Variable@170', 'block cR@239>- fooR@284>-', 'block'])
  })

  it("ESLint's code-path fixture for--continue-simple-no-test.js scopes as eslint-scope does", { meta: { steps: 898 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_4->s1_2->s1_3->s1_6->s1_2;\ns1_4->s1_5->s1_6->s1_7;\n*/\nfor (var i = 0; ; ++i) {\n    if (b) {\n        continue;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nContinueStatement"];\n    s1_2[label="UpdateExpression\\nIdentifier (i)"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_7[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_4->s1_2->s1_3->s1_6->s1_2;\n    s1_4->s1_5->s1_6->s1_7;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@98>Variable@98 iRW@109>Variable@98', 'block bR@122>- fooR@155>-', 'block'])
  })

  it("ESLint's code-path fixture for--continue-simple-no-update.js scopes as eslint-scope does", { meta: { steps: 998 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_7;\ns1_3->s1_6->s1_2;\ns1_4->s1_5->s1_6;\ns1_7->final;\n*/\nfor (var i = 0; i < 10;) {\n    if (b) {\n        continue;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nContinueStatement"];\n    s1_7[label="ForStatement:exit\\nProgram:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_7;\n    s1_3->s1_6->s1_2;\n    s1_4->s1_5->s1_6;\n    s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@117>Variable@117 iR@124>Variable@117', 'block bR@143>- fooR@176>-', 'block'])
  })

  it("ESLint's code-path fixture for--continue-simple.js scopes as eslint-scope does", { meta: { steps: 1094 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_4->s1_2->s1_8;\ns1_3->s1_7->s1_4;\ns1_5->s1_6->s1_7;\ns1_8->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    if (b) {\n        continue;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nContinueStatement"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_8[label="ForStatement:exit\\nProgram:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_4->s1_2->s1_8;\n    s1_3->s1_7->s1_4;\n    s1_5->s1_6->s1_7;\n    s1_8->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@123>Variable@123 iR@130>Variable@123 iRW@140>Variable@123', 'block bR@153>- fooR@186>-', 'block'])
  })

  it("ESLint's code-path fixture for--direct-nest.js scopes as eslint-scope does", { meta: { steps: 1208 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_5;\ns1_2->s1_9;\ns1_5->s1_8->s1_4->s1_2;\ns1_9->final;\n*/\nfor (var i = 0; i < 10; ++i)\n    for (var j = 0; j < 10; ++j)\n        foo\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)\\nIdentifier:exit (i)\\nLiteral:exit (0)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)\\nIdentifier:exit (i)\\nLiteral:exit (10)\\nBinaryExpression:exit"];\n    s1_3[label="ForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (j)\\nLiteral (0)\\nIdentifier:exit (j)\\nLiteral:exit (0)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_5[label="BinaryExpression\\nIdentifier (j)\\nLiteral (10)\\nIdentifier:exit (j)\\nLiteral:exit (10)\\nBinaryExpression:exit"];\n    s1_6[label="ExpressionStatement\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nExpressionStatement:exit"];\n    s1_7[label="UpdateExpression\\nIdentifier (j)\\nIdentifier:exit (j)\\nUpdateExpression:exit"];\n    s1_9[label="ForStatement:exit\\nProgram:exit"];\n    s1_8[label="ForStatement:exit"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)\\nIdentifier:exit (i)\\nUpdateExpression:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_5;\n    s1_2->s1_9;\n    s1_5->s1_8->s1_4->s1_2;\n    s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@123>Variable@123 iR@130>Variable@123 iRW@140>Variable@123 jW@156>Variable@156 jR@163>Variable@156 jRW@173>Variable@156 fooR@184>-'])
  })

  it("ESLint's code-path fixture for--empty.js scopes as eslint-scope does", { meta: { steps: 157 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_2->s1_3;\n*/\nfor (;;) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement"];\n    s1_2[label="BlockStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_2->s1_3;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'block'])
  })

  it("ESLint's code-path fixture for--simple-fork-in-test-update.js scopes as eslint-scope does", { meta: { steps: 1199 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_10->s1_2->s1_4->s1_5->s1_11;\ns1_7->s1_9->s1_10;\ns1_11->final;\n*/\nfor (var i = 0; i < 10 ? true : false; ++i ? 1 : 2) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="ConditionalExpression\\nBinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="Literal (true)"];\n    s1_5[label="ConditionalExpression:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="ConditionalExpression\\nUpdateExpression\\nIdentifier (i)"];\n    s1_8[label="Literal (1)"];\n    s1_10[label="ConditionalExpression:exit"];\n    s1_4[label="Literal (false)"];\n    s1_11[label="ForStatement:exit\\nProgram:exit"];\n    s1_9[label="Literal (2)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_10->s1_2->s1_4->s1_5->s1_11;\n    s1_7->s1_9->s1_10;\n    s1_11->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@139>Variable@139 iR@146>Variable@139 iRW@171>Variable@139', 'block fooR@188>-'])
  })

  it("ESLint's code-path fixture for--simple-no-test.js scopes as eslint-scope does", { meta: { steps: 625 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_3->s1_4;\n*/\nfor (var i = 0; ; ++i) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_2[label="UpdateExpression\\nIdentifier (i)"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_3->s1_4;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@62>Variable@62 iRW@73>Variable@62', 'block fooR@82>-'])
  })

  it("ESLint's code-path fixture for--simple-no-update.js scopes as eslint-scope does", { meta: { steps: 682 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_4->final;\n*/\nfor (var i = 0; i < 10;) {\n    ++i;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nUpdateExpression\\nIdentifier (i)"];\n    s1_4[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@69>Variable@69 iR@76>Variable@69', 'block iRW@93>Variable@69'])
  })

  it("ESLint's code-path fixture for--simple-test-true.js scopes as eslint-scope does", { meta: { steps: 688 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2;\ns1_3->s1_5;\n*/\nfor (var i = 0; true; ++i) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="Literal (true)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2;\n    s1_3->s1_5;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@74>Variable@74 iRW@89>Variable@74', 'block fooR@98>-'])
  })

  it("ESLint's code-path fixture for--simple.js scopes as eslint-scope does", { meta: { steps: 821 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5->final;\n*/\nfor (var i = 0; i < 10; ++i) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (i)\\nLiteral (0)"];\n    s1_2[label="BinaryExpression\\nIdentifier (i)\\nLiteral (10)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="UpdateExpression\\nIdentifier (i)"];\n    s1_5[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module iW@75>Variable@75 iR@82>Variable@75 iRW@92>Variable@75', 'block fooR@101>-'])
  })

  it("ESLint's code-path fixture for-in--break-always.js scopes as eslint-scope does", { meta: { steps: 656 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_6->final;\n*/\nfor (var a in [0]) {\n    foo();\n    break;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_5->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@111>Variable@111', 'block fooR@127>-'])
  })

  it("ESLint's code-path fixture for-in--break-label.js scopes as eslint-scope does", { meta: { steps: 1756 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_5;\ns1_3->s1_15;\ns1_6->s1_14->s1_2;\ns1_7->s1_10;\ns1_8->s1_15;\ns1_10->s1_13;\ns1_11->s1_14;\ns1_13->s1_14->s1_15->final;\n*/\nA: for (var a in [0]) {\n    B: for (var b in [1]) {\n        if (c) {\n            break A;\n        }\n        if (d) {\n            break B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_10[label="IfStatement\\nIdentifier (d)"];\n    s1_11[label="BlockStatement\\nBreakStatement\\nIdentifier (B)"];\n    s1_12[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_13[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_15[label="ForInStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_14[label="ForInStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_5;\n    s1_3->s1_15;\n    s1_6->s1_14->s1_2;\n    s1_7->s1_10;\n    s1_8->s1_15;\n    s1_10->s1_13;\n    s1_11->s1_14;\n    s1_13->s1_14->s1_15->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@237>Variable@237', 'block bW@265>Variable@265', 'block cR@289>- dR@337>- fooR@381>-', 'block', 'block'])
  })

  it("ESLint's code-path fixture for-in--break-nest.js scopes as eslint-scope does", { meta: { steps: 1240 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_5;\ns1_3->s1_12;\ns1_6->s1_11->s1_2;\ns1_7->s1_10;\ns1_8->s1_11;\ns1_10->s1_11->s1_12->final;\n*/\nfor (var a in [0]) {\n    for (var b in [1]) {\n        if (c) {\n            break;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nBreakStatement"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_12[label="ForInStatement:exit\\nProgram:exit"];\n    s1_11[label="ForInStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_5;\n    s1_3->s1_12;\n    s1_6->s1_11->s1_2;\n    s1_7->s1_10;\n    s1_8->s1_11;\n    s1_10->s1_11->s1_12->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@185>Variable@185', 'block bW@210>Variable@210', 'block cR@234>- fooR@276>-', 'block'])
  })

  it("ESLint's code-path fixture for-in--break-simple.js scopes as eslint-scope does", { meta: { steps: 866 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_6->s1_7->s1_2;\ns1_3->s1_8;\ns1_4->s1_7;\ns1_5->s1_8;\ns1_7->s1_8->final;\n*/\nfor (var a in [0]) {\n    if (b) {\n        break;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nBreakStatement"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_8[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_6->s1_7->s1_2;\n    s1_3->s1_8;\n    s1_4->s1_7;\n    s1_5->s1_8;\n    s1_7->s1_8->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@135>Variable@135', 'block bR@155>- fooR@185>-', 'block'])
  })

  it("ESLint's code-path fixture for-in--continue-always.js scopes as eslint-scope does", { meta: { steps: 656 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_6;\ns1_4->s1_5->s1_2;\ns1_4->s1_6;\ns1_5->s1_6->final;\n*/\nfor (var a in [0]) {\n    foo();\n    continue;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nContinueStatement"];\n    s1_6[label="ForInStatement:exit\\nProgram:exit"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_2;\n    s1_3->s1_6;\n    s1_4->s1_5->s1_2;\n    s1_4->s1_6;\n    s1_5->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@123>Variable@123', 'block fooR@139>-'])
  })

  it("ESLint's code-path fixture for-in--continue-label.js scopes as eslint-scope does", { meta: { steps: 1758 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_2;\ns1_3->s1_15;\ns1_6->s1_14->s1_2;\ns1_7->s1_10->s1_11->s1_5;\ns1_8->s1_9->s1_10;\ns1_14->s1_15;\ns1_10->s1_13->s1_5;\ns1_11->s1_12->s1_13;\ns1_8->s1_15;\ns1_13->s1_14;\ns1_11->s1_14;\ns1_15->final;\n*/\nA: for (var a in [0]) {\n    B: for (var b in [1]) {\n        if (c) {\n            continue A;\n        }\n        if (d) {\n            continue B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nContinueStatement\\nIdentifier (A)"];\n    s1_15[label="ForInStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_14[label="ForInStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    s1_10[label="IfStatement\\nIdentifier (d)"];\n    s1_11[label="BlockStatement\\nContinueStatement\\nIdentifier (B)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_13[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_12[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_2;\n    s1_3->s1_15;\n    s1_6->s1_14->s1_2;\n    s1_7->s1_10->s1_11->s1_5;\n    s1_8->s1_9->s1_10;\n    s1_14->s1_15;\n    s1_10->s1_13->s1_5;\n    s1_11->s1_12->s1_13;\n    s1_8->s1_15;\n    s1_13->s1_14;\n    s1_11->s1_14;\n    s1_15->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@276>Variable@276', 'block bW@304>Variable@304', 'block cR@328>- dR@379>- fooR@426>-', 'block', 'block'])
  })

  it("ESLint's code-path fixture for-in--continue-nest.js scopes as eslint-scope does", { meta: { steps: 1240 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_5;\ns1_3->s1_12;\ns1_6->s1_11->s1_2;\ns1_7->s1_10->s1_5;\ns1_8->s1_9->s1_10;\ns1_11->s1_12;\ns1_10->s1_11;\ns1_8->s1_11;\ns1_12->final;\n*/\nfor (var a in [0]) {\n    for (var b in [1]) {\n        if (c) {\n            continue;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nContinueStatement"];\n    s1_12[label="ForInStatement:exit\\nProgram:exit"];\n    s1_11[label="ForInStatement:exit\\nBlockStatement:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_5;\n    s1_3->s1_12;\n    s1_6->s1_11->s1_2;\n    s1_7->s1_10->s1_5;\n    s1_8->s1_9->s1_10;\n    s1_11->s1_12;\n    s1_10->s1_11;\n    s1_8->s1_11;\n    s1_12->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@211>Variable@211', 'block bW@236>Variable@236', 'block cR@260>- fooR@305>-', 'block'])
  })

  it("ESLint's code-path fixture for-in--continue-simple.js scopes as eslint-scope does", { meta: { steps: 866 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\ns1_3->s1_8;\ns1_4->s1_7->s1_2;\ns1_5->s1_6->s1_7->s1_8;\ns1_5->s1_8->final;\n*/\nfor (var a in [0]) {\n    if (b) {\n        continue;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nContinueStatement"];\n    s1_8[label="ForInStatement:exit\\nProgram:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\n    s1_3->s1_8;\n    s1_4->s1_7->s1_2;\n    s1_5->s1_6->s1_7->s1_8;\n    s1_5->s1_8->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@141>Variable@141', 'block bR@161>- fooR@194>-', 'block'])
  })

  it("ESLint's code-path fixture for-in--direct-nest.js scopes as eslint-scope does", { meta: { steps: 626 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_5;\ns1_3->s1_9;\ns1_6->s1_8->s1_2;\ns1_7->s1_8->s1_9->final;\n*/\nfor (var a in {}) \n    for (var b in {})\n        foo;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ObjectExpression\\nObjectExpression:exit"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)\\nIdentifier:exit (a)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_4[label="ForInStatement"];\n    s1_6[label="ObjectExpression\\nObjectExpression:exit"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)\\nIdentifier:exit (b)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_7[label="ExpressionStatement\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nExpressionStatement:exit"];\n    s1_9[label="ForInStatement:exit\\nProgram:exit"];\n    s1_8[label="ForInStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_5;\n    s1_3->s1_9;\n    s1_6->s1_8->s1_2;\n    s1_7->s1_8->s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@135>Variable@135 bW@158>Variable@158 fooR@175>-'])
  })

  it("ESLint's code-path fixture for-in--empty.js scopes as eslint-scope does", { meta: { steps: 386 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;\n*/\nfor (var a in [0]) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement"];\n    s1_5[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_2;\n    s1_3->s1_5;\n    s1_4->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@93>Variable@93', 'block'])
  })

  it("ESLint's code-path fixture for-in--simple.js scopes as eslint-scope does", { meta: { steps: 593 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;\n*/\nfor (var a in [0]) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_2;\n    s1_3->s1_5;\n    s1_4->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@93>Variable@93', 'block fooR@109>-'])
  })

  it("ESLint's code-path fixture for-of--break-always.js scopes as eslint-scope does", { meta: { steps: 660 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_6->final;\n*/\nfor (var a of [0]) {\n    foo();\n    break;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_5->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@111>Variable@111', 'block fooR@127>-'])
  })

  it("ESLint's code-path fixture for-of--break-label.js scopes as eslint-scope does", { meta: { steps: 1764 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_5;\ns1_3->s1_15;\ns1_6->s1_14->s1_2;\ns1_7->s1_10;\ns1_8->s1_15;\ns1_10->s1_13;\ns1_11->s1_14;\ns1_13->s1_14->s1_15->final;\n*/\nA: for (var a of [0]) {\n    B: for (var b of [1]) {\n        if (c) {\n            break A;\n        }\n        if (d) {\n            break B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_10[label="IfStatement\\nIdentifier (d)"];\n    s1_11[label="BlockStatement\\nBreakStatement\\nIdentifier (B)"];\n    s1_12[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_13[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_15[label="ForInStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_14[label="ForInStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_5;\n    s1_3->s1_15;\n    s1_6->s1_14->s1_2;\n    s1_7->s1_10;\n    s1_8->s1_15;\n    s1_10->s1_13;\n    s1_11->s1_14;\n    s1_13->s1_14->s1_15->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@237>Variable@237', 'block bW@265>Variable@265', 'block cR@289>- dR@337>- fooR@381>-', 'block', 'block'])
  })

  it("ESLint's code-path fixture for-of--break-nest.js scopes as eslint-scope does", { meta: { steps: 1248 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_5;\ns1_3->s1_12;\ns1_6->s1_11->s1_2;\ns1_7->s1_10;\ns1_8->s1_11;\ns1_10->s1_11->s1_12->final;\n*/\nfor (var a of [0]) {\n    for (var b of [1]) {\n        if (c) {\n            break;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nBreakStatement"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_12[label="ForInStatement:exit\\nProgram:exit"];\n    s1_11[label="ForInStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_9->s1_10->s1_5;\n    s1_3->s1_12;\n    s1_6->s1_11->s1_2;\n    s1_7->s1_10;\n    s1_8->s1_11;\n    s1_10->s1_11->s1_12->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@185>Variable@185', 'block bW@210>Variable@210', 'block cR@234>- fooR@276>-', 'block'])
  })

  it("ESLint's code-path fixture for-of--break-simple.js scopes as eslint-scope does", { meta: { steps: 870 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_6->s1_7->s1_2;\ns1_3->s1_8;\ns1_4->s1_7;\ns1_5->s1_8;\ns1_7->s1_8->final;\n*/\nfor (var a of [0]) {\n    if (b) {\n        break;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nBreakStatement"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_8[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_6->s1_7->s1_2;\n    s1_3->s1_8;\n    s1_4->s1_7;\n    s1_5->s1_8;\n    s1_7->s1_8->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@135>Variable@135', 'block bR@155>- fooR@185>-', 'block'])
  })

  it("ESLint's code-path fixture for-of--continue-always.js scopes as eslint-scope does", { meta: { steps: 660 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_6;\ns1_4->s1_5->s1_2;\ns1_4->s1_6;\ns1_5->s1_6->final;\n*/\nfor (var a of [0]) {\n    foo();\n    continue;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nContinueStatement"];\n    s1_6[label="ForInStatement:exit\\nProgram:exit"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_2;\n    s1_3->s1_6;\n    s1_4->s1_5->s1_2;\n    s1_4->s1_6;\n    s1_5->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@123>Variable@123', 'block fooR@139>-'])
  })

  it("ESLint's code-path fixture for-of--continue-label.js scopes as eslint-scope does", { meta: { steps: 1766 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_2;\ns1_3->s1_15;\ns1_6->s1_14->s1_2;\ns1_7->s1_10->s1_11->s1_5;\ns1_8->s1_9->s1_10;\ns1_14->s1_15;\ns1_10->s1_13->s1_5;\ns1_11->s1_12->s1_13;\ns1_8->s1_15;\ns1_13->s1_14;\ns1_11->s1_14;\ns1_15->final;\n*/\nA: for (var a of [0]) {\n    B: for (var b of [1]) {\n        if (c) {\n            continue A;\n        }\n        if (d) {\n            continue B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nContinueStatement\\nIdentifier (A)"];\n    s1_15[label="ForInStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_14[label="ForInStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    s1_10[label="IfStatement\\nIdentifier (d)"];\n    s1_11[label="BlockStatement\\nContinueStatement\\nIdentifier (B)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_13[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_12[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_2;\n    s1_3->s1_15;\n    s1_6->s1_14->s1_2;\n    s1_7->s1_10->s1_11->s1_5;\n    s1_8->s1_9->s1_10;\n    s1_14->s1_15;\n    s1_10->s1_13->s1_5;\n    s1_11->s1_12->s1_13;\n    s1_8->s1_15;\n    s1_13->s1_14;\n    s1_11->s1_14;\n    s1_15->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@276>Variable@276', 'block bW@304>Variable@304', 'block cR@328>- dR@379>- fooR@426>-', 'block', 'block'])
  })

  it("ESLint's code-path fixture for-of--continue-nest.js scopes as eslint-scope does", { meta: { steps: 1248 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_5;\ns1_3->s1_12;\ns1_6->s1_11->s1_2;\ns1_7->s1_10->s1_5;\ns1_8->s1_9->s1_10;\ns1_11->s1_12;\ns1_10->s1_11;\ns1_8->s1_11;\ns1_12->final;\n*/\nfor (var a of [0]) {\n    for (var b of [1]) {\n        if (c) {\n            continue;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nForInStatement"];\n    s1_6[label="ArrayExpression\\nLiteral (1)"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)"];\n    s1_7[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_8[label="BlockStatement\\nContinueStatement"];\n    s1_12[label="ForInStatement:exit\\nProgram:exit"];\n    s1_11[label="ForInStatement:exit\\nBlockStatement:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_9[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_8->s1_5;\n    s1_3->s1_12;\n    s1_6->s1_11->s1_2;\n    s1_7->s1_10->s1_5;\n    s1_8->s1_9->s1_10;\n    s1_11->s1_12;\n    s1_10->s1_11;\n    s1_8->s1_11;\n    s1_12->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@211>Variable@211', 'block bW@236>Variable@236', 'block cR@260>- fooR@305>-', 'block'])
  })

  it("ESLint's code-path fixture for-of--continue-simple.js scopes as eslint-scope does", { meta: { steps: 870 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\ns1_3->s1_8;\ns1_4->s1_7->s1_2;\ns1_5->s1_6->s1_7->s1_8;\ns1_5->s1_8->final;\n*/\nfor (var a of [0]) {\n    if (b) {\n        continue;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_5[label="BlockStatement\\nContinueStatement"];\n    s1_8[label="ForInStatement:exit\\nProgram:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_5->s1_2;\n    s1_3->s1_8;\n    s1_4->s1_7->s1_2;\n    s1_5->s1_6->s1_7->s1_8;\n    s1_5->s1_8->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@141>Variable@141', 'block bR@161>- fooR@194>-', 'block'])
  })

  it("ESLint's code-path fixture for-of--direct-nest.js scopes as eslint-scope does", { meta: { steps: 634 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_5;\ns1_3->s1_9;\ns1_6->s1_8->s1_2;\ns1_7->s1_8->s1_9->final;\n*/\nfor (var a of []) \n    for (var b of [])\n        foo;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForOfStatement"];\n    s1_3[label="ArrayExpression\\nArrayExpression:exit"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)\\nIdentifier:exit (a)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_4[label="ForOfStatement"];\n    s1_6[label="ArrayExpression\\nArrayExpression:exit"];\n    s1_5[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (b)\\nIdentifier:exit (b)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_7[label="ExpressionStatement\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nExpressionStatement:exit"];\n    s1_9[label="ForOfStatement:exit\\nProgram:exit"];\n    s1_8[label="ForOfStatement:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_6->s1_5->s1_7->s1_5;\n    s1_3->s1_9;\n    s1_6->s1_8->s1_2;\n    s1_7->s1_8->s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@135>Variable@135 bW@158>Variable@158 fooR@175>-'])
  })

  it("ESLint's code-path fixture for-of--empty.js scopes as eslint-scope does", { meta: { steps: 390 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;\n*/\nfor (var a of [0]) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement"];\n    s1_5[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_2;\n    s1_3->s1_5;\n    s1_4->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@93>Variable@93', 'block'])
  })

  it("ESLint's code-path fixture for-of--simple.js scopes as eslint-scope does", { meta: { steps: 597 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_4->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;\n*/\nfor (var a of [0]) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForInStatement"];\n    s1_3[label="ArrayExpression\\nLiteral (0)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (a)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="ForInStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_4->s1_2;\n    s1_3->s1_5;\n    s1_4->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aW@93>Variable@93', 'block fooR@109>-'])
  })

  it("ESLint's code-path fixture function--in-condition-expr.js scopes as eslint-scope does", { meta: { steps: 598 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s3_1->final;\n*/\n/*expected\ninitial->s1_1->s1_2->s1_4;\ns1_1->s1_3->s1_4->final;\n*/\n(\n    foo ? function foo() {}\n        : function bar() {}\n)();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionExpression\\nIdentifier (foo)\\nBlockStatement"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s3_1[label="FunctionExpression\\nIdentifier (bar)\\nBlockStatement"];\n    initial->s3_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nExpressionStatement\\nCallExpression\\nConditionalExpression\\nIdentifier (foo)"];\n    s1_2[label="FunctionExpression"];\n    s1_4[label="ConditionalExpression:exit\\nCallExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="FunctionExpression"];\n    initial->s1_1->s1_2->s1_4;\n    s1_1->s1_3->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module fooR@144>-', 'function-expression-name', 'function', 'function-expression-name', 'function'])
  })

  it("ESLint's code-path fixture function--in-logical-right.js scopes as eslint-scope does", { meta: { steps: 420 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\nvar foo = native || function foo() {};\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionExpression\\nIdentifier (foo)\\nBlockStatement"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nVariableDeclaration\\nVariableDeclarator\\nIdentifier (foo)\\nLogicalExpression\\nIdentifier (native)"];\n    s1_2[label="FunctionExpression"];\n    s1_3[label="LogicalExpression:exit\\nVariableDeclarator:exit\\nVariableDeclaration:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module fooW@100>Variable@100 nativeR@106>-', 'function-expression-name', 'function'])
  })

  it("ESLint's code-path fixture function--new.js scopes as eslint-scope does", { meta: { steps: 946 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->s2_2->s2_4;\ns2_1->s2_3->s2_4->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nfunction Foo() { this.a = b ? c : d }; new Foo()\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionDeclaration:enter\\nIdentifier (Foo)\\nBlockStatement:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nMemberExpression:enter\\nThisExpression\\nIdentifier (a)\\nMemberExpression:exit\\nConditionalExpression:enter\\nIdentifier (b)"];\n    s2_2[label="Identifier (c)"];\n    s2_4[label="ConditionalExpression:exit\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nFunctionDeclaration:exit"];\n    s2_3[label="Identifier (d)"];\n    initial->s2_1->s2_2->s2_4;\n    s2_1->s2_3->s2_4->final;\n}\n \ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nFunctionDeclaration\\nEmptyStatement\\nExpressionStatement:enter\\nNewExpression:enter\\nIdentifier (Foo)\\nNewExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module FooR@145>FunctionName@111', 'function bR@128>- cR@132>- dR@136>-'])
  })

  it("ESLint's code-path fixture function--simple.js scopes as eslint-scope does", { meta: { steps: 812 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nfoo(0);\n\nfunction foo(a) {\n    console.log(a);\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionDeclaration\\nIdentifier (foo)\\nIdentifier (a)\\nBlockStatement\\nExpressionStatement\\nCallExpression\\nMemberExpression\\nIdentifier (console)\\nIdentifier (log)\\nIdentifier (a)"];\n    initial->s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLiteral (0)"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module fooR@72>FunctionName@90', 'function consoleR@103>- aR@115>Parameter@94'])
  })

  it("ESLint's code-path fixture generator-yield-return-1.js scopes as eslint-scope does", { meta: { steps: 1016 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3->s2_4;\ns2_2->s2_4;\ns2_1->final;\ns2_4->final;\ns2_1->thrown;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\nfunction* generator(flag) {\n    yield 1;\n    if (flag) {\n        foo();\n    }\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s2_1[label="FunctionDeclaration:enter\\nIdentifier (generator)\\nIdentifier (flag)\\nBlockStatement:enter\\nExpressionStatement:enter\\nYieldExpression:enter\\nLiteral (1)"];\n    s2_2[label="YieldExpression:exit\\nExpressionStatement:exit\\nIfStatement:enter\\nIdentifier (flag)"];\n    s2_3[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s2_4[label="IfStatement:exit\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nFunctionDeclaration:exit"];\n    initial->s2_1->s2_2->s2_3->s2_4;\n    s2_2->s2_4;\n    s2_1->final;\n    s2_4->final;\n    s2_1->thrown;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nFunctionDeclaration\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'function flagR@185>Parameter@156 barR@218>-', 'block fooR@201>-'])
  })

  it("ESLint's code-path fixture if-1.js scopes as eslint-scope does", { meta: { steps: 439 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\nif (a) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nIdentifier (a)"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_3[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@64>-', 'block fooR@73>-'])
  })

  it("ESLint's code-path fixture if-2.js scopes as eslint-scope does", { meta: { steps: 712 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4;\ns1_1->s1_3->s1_4->final;\n*/\nif (a) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nIdentifier (a)"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_4;\n    s1_1->s1_3->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@70>-', 'block fooR@79>-', 'block barR@99>-'])
  })

  it("ESLint's code-path fixture if-3.js scopes as eslint-scope does", { meta: { steps: 1339 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_9;\ns1_1->s1_3->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_3->s1_7->s1_8;\ns1_4->s1_6;\ns1_9->final;\n*/\nif (a) {\n    foo();\n} else if (b) {\n    if (c) {\n        bar();\n    }\n} else {\n    hoge();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_3[label="IfStatement\\nIdentifier (b)\\nIdentifier:exit (b)"];\n    s1_4[label="BlockStatement\\nIfStatement\\nIdentifier (c)\\nIdentifier:exit (c)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="IfStatement:exit\\nBlockStatement:exit"];\n    s1_8[label="IfStatement:exit"];\n    s1_7[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (hoge)\\nIdentifier:exit (hoge)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_9;\n    s1_1->s1_3->s1_4->s1_5->s1_6->s1_8->s1_9;\n    s1_3->s1_7->s1_8;\n    s1_4->s1_6;\n    s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@130>- bR@157>-', 'block fooR@139>-', 'block cR@170>-', 'block barR@183>-', 'block hogeR@209>-'])
  })

  it("ESLint's code-path fixture if-6.js scopes as eslint-scope does", { meta: { steps: 861 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6->s1_8->s1_9;\ns1_1->s1_9;\ns1_2->s1_7->s1_8;\ns1_3->s1_5->s1_6;\ns1_9->final;\n*/\nif (a)\n    if (b)\n        if (c)\n            foo;\n        else\n            bar;\n    else\n        baz;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="IfStatement\\nIdentifier (b)\\nIdentifier:exit (b)"];\n    s1_3[label="IfStatement\\nIdentifier (c)\\nIdentifier:exit (c)"];\n    s1_4[label="ExpressionStatement\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nExpressionStatement:exit"];\n    s1_6[label="IfStatement:exit"];\n    s1_8[label="IfStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_7[label="ExpressionStatement\\nIdentifier (baz)\\nIdentifier:exit (baz)\\nExpressionStatement:exit"];\n    s1_5[label="ExpressionStatement\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nExpressionStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6->s1_8->s1_9;\n    s1_1->s1_9;\n    s1_2->s1_7->s1_8;\n    s1_3->s1_5->s1_6;\n    s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@130>- bR@141>- cR@156>- fooR@171>- barR@201>- bazR@223>-'])
  })

  it("ESLint's code-path fixture logical--and-qq.js scopes as eslint-scope does", { meta: { steps: 444 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;\n*/\n(a && b) ?? c;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nLogicalExpression:enter\\nLogicalExpression:enter\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)\\nLogicalExpression:exit"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_1->s1_4->final;\n}*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@91>- bR@96>- cR@102>-'])
  })

  it("ESLint's code-path fixture logical--do-while-and-1.js scopes as eslint-scope does", { meta: { steps: 578 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_4;\ns1_3->s1_4->final;\n*/\ndo {\n    foo();\n} while (a && b);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_4;\n    s1_3->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@97>- bR@102>-', 'block fooR@81>-'])
  })

  it("ESLint's code-path fixture logical--do-while-and-2.js scopes as eslint-scope does", { meta: { steps: 856 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_6->final;\n*/\ndo {\n    foo();\n} while (a && b && c && d);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="Identifier (d)"];\n    s1_6[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_5->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@133>- bR@138>- cR@143>- dR@148>-', 'block fooR@117>-'])
  })

  it("ESLint's code-path fixture logical--do-while-mix-1.js scopes as eslint-scope does", { meta: { steps: 717 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_2;\ns1_4->s1_5->final;\n*/\ndo {\n    foo();\n} while (a && b || c);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_2;\n    s1_4->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@115>- bR@120>- cR@125>-', 'block fooR@99>-'])
  })

  it("ESLint's code-path fixture logical--do-while-mix-2.js scopes as eslint-scope does", { meta: { steps: 717 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_2;\ns1_3->s1_5;\ns1_4->s1_5->final;\n*/\ndo {\n    foo();\n} while (a || b && c);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="LogicalExpression\\nIdentifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_2;\n    s1_3->s1_5;\n    s1_4->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@115>- bR@120>- cR@125>-', 'block fooR@99>-'])
  })

  it("ESLint's code-path fixture logical--do-while-or-1.js scopes as eslint-scope does", { meta: { steps: 578 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_2;\ns1_3->s1_4->final;\n*/\ndo {\n    foo();\n} while (a || b);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_2;\n    s1_3->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@97>- bR@102>-', 'block fooR@81>-'])
  })

  it("ESLint's code-path fixture logical--do-while-or-2.js scopes as eslint-scope does", { meta: { steps: 856 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_2;\ns1_3->s1_2;\ns1_4->s1_2;\ns1_5->s1_6->final;\n*/\ndo {\n    foo();\n} while (a || b || c || d);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="Identifier (d)"];\n    s1_6[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_2;\n    s1_3->s1_2;\n    s1_4->s1_2;\n    s1_5->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@133>- bR@138>- cR@143>- dR@148>-', 'block fooR@117>-'])
  })

  it("ESLint's code-path fixture logical--do-while-qq-1.js scopes as eslint-scope does", { meta: { steps: 578 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_2;\ns1_3->s1_4;\ns1_2->s1_4->final;\n*/\ndo {\n    foo();\n} while (a ?? b);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nIdentifier:exit (a)"];\n    s1_3[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_4[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_2;\n    s1_3->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@109>- bR@114>-', 'block fooR@93>-'])
  })

  it("ESLint's code-path fixture logical--do-while-qq-2.js scopes as eslint-scope does", { meta: { steps: 856 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_2;\ns1_3->s1_2;\ns1_4->s1_2;\ns1_5->s1_6;\ns1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6->final;\n*/\ndo {\n    foo();\n} while (a ?? b ?? c ?? d);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nDoWhileStatement"];\n    s1_2[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nIdentifier:exit (a)"];\n    s1_3[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_4[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit"];\n    s1_5[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_6[label="DoWhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_2;\n    s1_3->s1_2;\n    s1_4->s1_2;\n    s1_5->s1_6;\n    s1_2->s1_6;\n    s1_3->s1_6;\n    s1_4->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@169>- bR@174>- cR@179>- dR@184>-', 'block fooR@153>-'])
  })

  it("ESLint's code-path fixture logical--for-and-1.js scopes as eslint-scope does", { meta: { steps: 731 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\ns1_3->s1_6->final;\n*/\nfor (init; a && b; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="Identifier (update)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_6;\n    s1_3->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@89>- aR@95>- bR@100>- updateR@103>-', 'block fooR@117>-'])
  })

  it("ESLint's code-path fixture logical--for-and-2.js scopes as eslint-scope does", { meta: { steps: 1009 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_2->s1_8;\ns1_3->s1_8;\ns1_4->s1_8;\ns1_5->s1_8->final;\n*/\nfor (init; a && b && c && d; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="Identifier (d)"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="Identifier (update)"];\n    s1_8[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_2->s1_8;\n    s1_3->s1_8;\n    s1_4->s1_8;\n    s1_5->s1_8->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@125>- aR@131>- bR@136>- cR@141>- dR@146>- updateR@149>-', 'block fooR@163>-'])
  })

  it("ESLint's code-path fixture logical--for-and-3.js scopes as eslint-scope does", { meta: { steps: 655 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;\n*/\nfor (init; a && b;) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@83>- aR@89>- bR@94>-', 'block fooR@104>-'])
  })

  it("ESLint's code-path fixture logical--for-mix-1.js scopes as eslint-scope does", { meta: { steps: 870 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_4;\ns1_3->s1_5;\ns1_4->s1_7->final;\n*/\nfor (init; a && b || c; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="Identifier (update)"];\n    s1_7[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_4;\n    s1_3->s1_5;\n    s1_4->s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@107>- aR@113>- bR@118>- cR@123>- updateR@126>-', 'block fooR@140>-'])
  })

  it("ESLint's code-path fixture logical--for-mix-2.js scopes as eslint-scope does", { meta: { steps: 870 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_5;\ns1_3->s1_7;\ns1_4->s1_7->final;\n*/\nfor (init; a || b && c; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="LogicalExpression\\nIdentifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="Identifier (update)"];\n    s1_7[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_5;\n    s1_3->s1_7;\n    s1_4->s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@107>- aR@113>- bR@118>- cR@123>- updateR@126>-', 'block fooR@140>-'])
  })

  it("ESLint's code-path fixture logical--for-mix-3.js scopes as eslint-scope does", { meta: { steps: 794 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_5;\ns1_4->s1_6->final;\n*/\nfor (init; a && b || c;) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\n    s1_3->s1_5;\n    s1_4->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@101>- aR@107>- bR@112>- cR@117>-', 'block fooR@127>-'])
  })

  it("ESLint's code-path fixture logical--for-or-1.js scopes as eslint-scope does", { meta: { steps: 731 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_6->final;\n*/\nfor (init; a || b; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="Identifier (update)"];\n    s1_6[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\n    s1_3->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@89>- aR@95>- bR@100>- updateR@103>-', 'block fooR@117>-'])
  })

  it("ESLint's code-path fixture logical--for-or-2.js scopes as eslint-scope does", { meta: { steps: 1009 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_8->final;\n*/\nfor (init; a || b || c || d; update) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="Identifier (d)"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="Identifier (update)"];\n    s1_8[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_2->s1_6;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_5->s1_8->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@125>- aR@131>- bR@136>- cR@141>- dR@146>- updateR@149>-', 'block fooR@163>-'])
  })

  it("ESLint's code-path fixture logical--for-or-3.js scopes as eslint-scope does", { meta: { steps: 655 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5->final;\n*/\nfor (init; a || b;) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nForStatement\\nIdentifier (init)"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="ForStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module initR@83>- aR@89>- bR@94>-', 'block fooR@104>-'])
  })

  it("ESLint's code-path fixture logical--if-and-1.js scopes as eslint-scope does", { meta: { steps: 578 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\nif (a && b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@82>- bR@87>-', 'block fooR@96>-'])
  })

  it("ESLint's code-path fixture logical--if-and-2.js scopes as eslint-scope does", { meta: { steps: 851 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_4->s1_5;\ns1_2->s1_4;\ns1_5->final;\n*/\nif (a && b) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_5;\n    s1_1->s1_4->s1_5;\n    s1_2->s1_4;\n    s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@94>- bR@99>-', 'block fooR@108>-', 'block barR@128>-'])
  })

  it("ESLint's code-path fixture logical--if-and-3.js scopes as eslint-scope does", { meta: { steps: 1402 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_9;\ns1_1->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_2->s1_4->s1_7->s1_8;\ns1_5->s1_7;\ns1_9->final;\n\n*/\nif (a && b) {\n    foo();\n} else if (c && d) {\n    bar();\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="IfStatement\\nLogicalExpression\\nIdentifier (c)\\nIdentifier:exit (c)"];\n    s1_5[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_8[label="IfStatement:exit"];\n    s1_7[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (qiz)\\nIdentifier:exit (qiz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_9;\n    s1_1->s1_4->s1_5->s1_6->s1_8->s1_9;\n    s1_2->s1_4->s1_7->s1_8;\n    s1_5->s1_7;\n    s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@137>- bR@142>- cR@169>- dR@174>-', 'block fooR@151>-', 'block barR@183>-', 'block qizR@203>-'])
  })

  it("ESLint's code-path fixture logical--if-and-4.js scopes as eslint-scope does", { meta: { steps: 1129 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\ns1_1->s1_6->s1_7;\ns1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_7->final;\n*/\nif (a && b && c && d) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="IfStatement:exit\\nProgram:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\n    s1_1->s1_6->s1_7;\n    s1_2->s1_6;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@130>- bR@135>- cR@140>- dR@145>-', 'block fooR@154>-', 'block barR@174>-'])
  })

  it("ESLint's code-path fixture logical--if-and-5.js scopes as eslint-scope does", { meta: { steps: 1488 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_8->s1_9;\ns1_2->s1_8;\ns1_3->s1_6->s1_7;\ns1_4->s1_6;\ns1_9->final;\n*/\nif (a && b) {\n    if (c && d) {\n        foo();\n    } else {\n        bar();\n    }\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nLogicalExpression\\nIdentifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="IfStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_8[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (qiz)"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\n    s1_1->s1_8->s1_9;\n    s1_2->s1_8;\n    s1_3->s1_6->s1_7;\n    s1_4->s1_6;\n    s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@142>- bR@147>-', 'block cR@160>- dR@165>-', 'block fooR@178>-', 'block barR@206>-', 'block qizR@232>-'])
  })

  it("ESLint's code-path fixture logical--if-mix-1.js scopes as eslint-scope does", { meta: { steps: 990 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_3->s1_5->s1_6->final;\n*/\nif (a && b || c) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="IfStatement:exit\\nProgram:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_3->s1_5->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@106>- bR@111>- cR@116>-', 'block fooR@125>-', 'block barR@145>-'])
  })

  it("ESLint's code-path fixture logical--if-mix-2.js scopes as eslint-scope does", { meta: { steps: 990 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_4;\ns1_2->s1_5->s1_6;\ns1_3->s1_5;\ns1_6->final;\n*/\nif (a || b && c) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="LogicalExpression\\nIdentifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="IfStatement:exit\\nProgram:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_4;\n    s1_2->s1_5->s1_6;\n    s1_3->s1_5;\n    s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@112>- bR@117>- cR@122>-', 'block fooR@131>-', 'block barR@151>-'])
  })

  it("ESLint's code-path fixture logical--if-mix-and-qq-1.js scopes as eslint-scope does", { meta: { steps: 990 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_3->s1_5->s1_6;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_6->final;\n*/\nif ((a && b) ?? c) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="IfStatement:exit\\nProgram:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_3->s1_5->s1_6;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@137>- bR@142>- cR@148>-', 'block fooR@157>-', 'block barR@177>-'])
  })

  it("ESLint's code-path fixture logical--if-mix-and-qq-2.js scopes as eslint-scope does", { meta: { steps: 990 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_5->s1_6;\ns1_2->s1_4;\ns1_3->s1_5;\ns1_2->s1_5;\ns1_6->final;\n*/\nif (a && (b ?? c)) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="LogicalExpression\\nIdentifier (b)\\nIdentifier:exit (b)"];\n    s1_3[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="IfStatement:exit\\nProgram:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_5->s1_6;\n    s1_2->s1_4;\n    s1_3->s1_5;\n    s1_2->s1_5;\n    s1_6->final;\n} \n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@124>- bR@130>- cR@135>-', 'block fooR@145>-', 'block barR@165>-'])
  })

  it("ESLint's code-path fixture logical--if-mix-or-qq-1.js scopes as eslint-scope does", { meta: { steps: 990 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_4;\ns1_2->s1_4;\ns1_3->s1_5->s1_6;\ns1_2->s1_5;\ns1_6->final;\n*/\nif ((a || b) ?? c) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="IfStatement:exit\\nProgram:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_4;\n    s1_2->s1_4;\n    s1_3->s1_5->s1_6;\n    s1_2->s1_5;\n    s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@125>- bR@130>- cR@136>-', 'block fooR@145>-', 'block barR@165>-'])
  })

  it("ESLint's code-path fixture logical--if-mix-or-qq-2.js scopes as eslint-scope does", { meta: { steps: 990 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_4;\ns1_2->s1_4;\ns1_3->s1_5->s1_6;\ns1_2->s1_5;\ns1_6->final;\n*/\nif (a || (b ?? c)) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="IfStatement:exit\\nProgram:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_4;\n    s1_2->s1_4;\n    s1_3->s1_5->s1_6;\n    s1_2->s1_5;\n    s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@124>- bR@130>- cR@135>-', 'block fooR@145>-', 'block barR@165>-'])
  })

  it("ESLint's code-path fixture logical--if-or-1.js scopes as eslint-scope does", { meta: { steps: 578 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;\n*/\nif (a || b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@82>- bR@87>-', 'block fooR@96>-'])
  })

  it("ESLint's code-path fixture logical--if-or-2.js scopes as eslint-scope does", { meta: { steps: 851 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_3;\ns1_2->s1_4->s1_5->final;\n*/\nif (a || b) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_5;\n    s1_1->s1_3;\n    s1_2->s1_4->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@88>- bR@93>-', 'block fooR@102>-', 'block barR@122>-'])
  })

  it("ESLint's code-path fixture logical--if-or-3.js scopes as eslint-scope does", { meta: { steps: 1402 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_9;\ns1_1->s1_3;\ns1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_4->s1_6;\ns1_5->s1_7->s1_8;\ns1_9->final;\n*/\nif (a || b) {\n    foo();\n} else if (c || d) {\n    bar();\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="IfStatement\\nLogicalExpression\\nIdentifier (c)\\nIdentifier:exit (c)"];\n    s1_5[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_8[label="IfStatement:exit"];\n    s1_7[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (qiz)\\nIdentifier:exit (qiz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_9;\n    s1_1->s1_3;\n    s1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\n    s1_4->s1_6;\n    s1_5->s1_7->s1_8;\n    s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@142>- bR@147>- cR@174>- dR@179>-', 'block fooR@156>-', 'block barR@188>-', 'block qizR@208>-'])
  })

  it("ESLint's code-path fixture logical--if-or-4.js scopes as eslint-scope does", { meta: { steps: 1129 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5;\ns1_4->s1_6->s1_7->final;\n*/\nif (a || b || c || d) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="IfStatement:exit\\nProgram:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5;\n    s1_4->s1_6->s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@124>- bR@129>- cR@134>- dR@139>-', 'block fooR@148>-', 'block barR@168>-'])
  })

  it("ESLint's code-path fixture logical--if-or-5.js scopes as eslint-scope does", { meta: { steps: 1488 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_3;\ns1_2->s1_8->s1_9;\ns1_3->s1_5;\ns1_4->s1_6->s1_7;\ns1_9->final;\n*/\nif (a || b) {\n    if (c || d) {\n        foo();\n    } else {\n        bar();\n    }\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nLogicalExpression\\nIdentifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="IfStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_8[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (qiz)"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\n    s1_1->s1_3;\n    s1_2->s1_8->s1_9;\n    s1_3->s1_5;\n    s1_4->s1_6->s1_7;\n    s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@142>- bR@147>-', 'block cR@160>- dR@165>-', 'block fooR@178>-', 'block barR@206>-', 'block qizR@232>-'])
  })

  it("ESLint's code-path fixture logical--if-qdot-1.js scopes as eslint-scope does", { meta: { steps: 1465 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_9->s1_11;\ns1_1->s1_3->s1_10->s1_11;\ns1_4->s1_6->s1_8->s1_9;\ns1_11->final;\n*/\nif (obj?.foo) {\n    if (obj?.bar) {\n        foo();\n    } else {\n        bar();\n    }\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nIfStatement:enter\\nChainExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="Identifier (foo)\\nMemberExpression:exit"];\n    s1_3[label="ChainExpression:exit"];\n    s1_4[label="BlockStatement:enter\\nIfStatement:enter\\nChainExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_5[label="Identifier (bar)\\nMemberExpression:exit"];\n    s1_6[label="ChainExpression:exit"];\n    s1_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];        \n    s1_9[label="IfStatement:exit\\nBlockStatement:exit"];\n    s1_11[label="IfStatement:exit\\nProgram:exit"];\n    s1_10[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (qiz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];       \n    s1_8[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];        \n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_9->s1_11;\n    s1_1->s1_3->s1_10->s1_11;\n    s1_4->s1_6->s1_8->s1_9;\n    s1_11->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module objR@146>-', 'block objR@166>-', 'block fooR@186>-', 'block barR@214>-', 'block qizR@240>-'])
  })

  it("ESLint's code-path fixture logical--if-qq-1.js scopes as eslint-scope does", { meta: { steps: 578 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4;\ns1_1->s1_4->final;\n*/\nif (a ?? b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_4[label="IfStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4;\n    s1_1->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@94>- bR@99>-', 'block fooR@108>-'])
  })

  it("ESLint's code-path fixture logical--if-qq-2.js scopes as eslint-scope does", { meta: { steps: 851 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5;\ns1_1->s1_3;\ns1_2->s1_4->s1_5;\ns1_1->s1_4;\ns1_5->final;\n*/\nif (a ?? b) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_5;\n    s1_1->s1_3;\n    s1_2->s1_4->s1_5;\n    s1_1->s1_4;\n    s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@106>- bR@111>-', 'block fooR@120>-', 'block barR@140>-'])
  })

  it("ESLint's code-path fixture logical--if-qq-3.js scopes as eslint-scope does", { meta: { steps: 1402 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_9;\ns1_1->s1_3;\ns1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\ns1_1->s1_4->s1_6;\ns1_5->s1_7->s1_8;\ns1_4->s1_7;\ns1_9->final;\n*/\nif (a ?? b) {\n    foo();\n} else if (c ?? d) {\n    bar();\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_4[label="IfStatement\\nLogicalExpression\\nIdentifier (c)\\nIdentifier:exit (c)"];\n    s1_5[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_8[label="IfStatement:exit"];\n    s1_7[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (qiz)\\nIdentifier:exit (qiz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_9;\n    s1_1->s1_3;\n    s1_2->s1_4->s1_5->s1_6->s1_8->s1_9;\n    s1_1->s1_4->s1_6;\n    s1_5->s1_7->s1_8;\n    s1_4->s1_7;\n    s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@160>- bR@165>- cR@192>- dR@197>-', 'block fooR@174>-', 'block barR@206>-', 'block qizR@226>-'])
  })

  it("ESLint's code-path fixture logical--if-qq-4.js scopes as eslint-scope does", { meta: { steps: 1129 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5;\ns1_4->s1_6->s1_7;\ns1_1->s1_6;\ns1_2->s1_6;\ns1_3->s1_6;\ns1_7->final;\n*/\nif (a ?? b ?? c ?? d) {\n    foo();\n} else {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit"];\n    s1_4[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_7[label="IfStatement:exit\\nProgram:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5;\n    s1_4->s1_6->s1_7;\n    s1_1->s1_6;\n    s1_2->s1_6;\n    s1_3->s1_6;\n    s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@166>- bR@171>- cR@176>- dR@181>-', 'block fooR@190>-', 'block barR@210>-'])
  })

  it("ESLint's code-path fixture logical--if-qq-5.js scopes as eslint-scope does", { meta: { steps: 1488 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\ns1_1->s1_3;\ns1_2->s1_8->s1_9;\ns1_3->s1_5;\ns1_4->s1_6->s1_7;\ns1_1->s1_8;\ns1_3->s1_6;\ns1_9->final;\n*/\nif (a ?? b) {\n    if (c ?? d) {\n        foo();\n    } else {\n        bar();\n    }\n} else {\n    qiz();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nIfStatement\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_2[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_3[label="BlockStatement\\nIfStatement\\nLogicalExpression\\nIdentifier (c)\\nIdentifier:exit (c)"];\n    s1_4[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_7[label="IfStatement:exit\\nBlockStatement:exit"];\n    s1_9[label="IfStatement:exit\\nProgram:exit"];\n    s1_8[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (qiz)\\nIdentifier:exit (qiz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nIdentifier:exit (bar)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_7->s1_9;\n    s1_1->s1_3;\n    s1_2->s1_8->s1_9;\n    s1_3->s1_5;\n    s1_4->s1_6->s1_7;\n    s1_1->s1_8;\n    s1_3->s1_6;\n    s1_9->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@166>- bR@171>-', 'block cR@184>- dR@189>-', 'block fooR@202>-', 'block barR@230>-', 'block qizR@256>-'])
  })

  it("ESLint's code-path fixture logical--simple-1.js scopes as eslint-scope does", { meta: { steps: 583 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->final;\n*/\na || b || c || d;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nExpressionStatement\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@96>- bR@101>- cR@106>- dR@111>-'])
  })

  it("ESLint's code-path fixture logical--simple-2.js scopes as eslint-scope does", { meta: { steps: 583 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->final;\n*/\na || b || (c || d);\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nExpressionStatement\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="LogicalExpression\\nIdentifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@96>- bR@101>- cR@107>- dR@112>-'])
  })

  it("ESLint's code-path fixture logical--simple-3.js scopes as eslint-scope does", { meta: { steps: 583 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->final;\n*/\na ?? b ?? c ?? d;\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nExpressionStatement\\nLogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_2[label="Identifier (b)"];\n    s1_3[label="Identifier (c)"];\n    s1_4[label="Identifier (d)"];\n    s1_5[label="LogicalExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@96>- bR@101>- cR@106>- dR@111>-'])
  })

  it("ESLint's code-path fixture logical--while-and-1.js scopes as eslint-scope does", { meta: { steps: 578 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;\n*/\nwhile (a && b) {\n    foo();\n}\n\n/*DOT\ndigraph {\nnode[shape=box,style="rounded,filled",fillcolor=white];\ninitial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\nfinal[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\ns1_1[label="Program\\nWhileStatement"];\ns1_2[label="LogicalExpression\\nIdentifier (a)"];\ns1_3[label="Identifier (b)"];\ns1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\ns1_5[label="WhileStatement:exit\\nProgram:exit"];\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@85>- bR@90>-', 'block fooR@99>-'])
  })

  it("ESLint's code-path fixture logical--while-and-2.js scopes as eslint-scope does", { meta: { steps: 856 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_5->s1_7->final;\n*/\nwhile (a && b && c && d) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="Identifier (d)"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\n    s1_3->s1_7;\n    s1_4->s1_7;\n    s1_5->s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@121>- bR@126>- cR@131>- dR@136>-', 'block fooR@145>-'])
  })

  it("ESLint's code-path fixture logical--while-mix-1.js scopes as eslint-scope does", { meta: { steps: 717 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\ns1_3->s1_5;\ns1_4->s1_6->final;\n*/\nwhile (a && b || c) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_4;\n    s1_3->s1_5;\n    s1_4->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@103>- bR@108>- cR@113>-', 'block fooR@122>-'])
  })

  it("ESLint's code-path fixture logical--while-mix-2.js scopes as eslint-scope does", { meta: { steps: 717 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_5;\ns1_3->s1_6;\ns1_4->s1_6->final;\n*/\nwhile (a || b && c) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="LogicalExpression\\nIdentifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_6[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_2->s1_5;\n    s1_3->s1_6;\n    s1_4->s1_6->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@103>- bR@108>- cR@113>-', 'block fooR@122>-'])
  })

  it("ESLint's code-path fixture logical--while-or-1.js scopes as eslint-scope does", { meta: { steps: 578 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5->final;\n*/\nwhile (a || b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@85>- bR@90>-', 'block fooR@99>-'])
  })

  it("ESLint's code-path fixture logical--while-or-2.js scopes as eslint-scope does", { meta: { steps: 856 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_7->final;\n*/\nwhile (a || b || c || d) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)"];\n    s1_3[label="Identifier (b)"];\n    s1_4[label="Identifier (c)"];\n    s1_5[label="Identifier (d)"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_6;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_5->s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@121>- bR@126>- cR@131>- dR@136>-', 'block fooR@145>-'])
  })

  it("ESLint's code-path fixture logical--while-qq-1.js scopes as eslint-scope does", { meta: { steps: 578 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\ns1_3->s1_5;\ns1_2->s1_5->final;\n*/\nwhile (a ?? b) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_3[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_4;\n    s1_3->s1_5;\n    s1_2->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@97>- bR@102>-', 'block fooR@111>-'])
  })

  it("ESLint's code-path fixture logical--while-qq-2.js scopes as eslint-scope does", { meta: { steps: 856 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_6;\ns1_3->s1_6;\ns1_4->s1_6;\ns1_5->s1_7;\ns1_2->s1_7;\ns1_3->s1_7;\ns1_4->s1_7->final;\n*/\nwhile (a ?? b ?? c ?? d) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="LogicalExpression\\nLogicalExpression\\nLogicalExpression\\nIdentifier (a)\\nIdentifier:exit (a)"];\n    s1_3[label="Identifier (b)\\nIdentifier:exit (b)\\nLogicalExpression:exit"];\n    s1_4[label="Identifier (c)\\nIdentifier:exit (c)\\nLogicalExpression:exit"];\n    s1_5[label="Identifier (d)\\nIdentifier:exit (d)\\nLogicalExpression:exit"];\n    s1_6[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_7[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_6;\n    s1_3->s1_6;\n    s1_4->s1_6;\n    s1_5->s1_7;\n    s1_2->s1_7;\n    s1_3->s1_7;\n    s1_4->s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@157>- bR@162>- cR@167>- dR@172>-', 'block fooR@181>-'])
  })

  it("ESLint's code-path fixture object-literal--conditional.js scopes as eslint-scope does", { meta: { steps: 595 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4;\ns1_1->s1_3->s1_4->final;\n*/\n\nx = { a: b ? c : d }\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (x)\\nObjectExpression:enter\\nProperty:enter\\nIdentifier (a)\\nConditionalExpression:enter\\nIdentifier\n    (b)"];\n    s1_2[label="Identifier (c)"];\n    s1_4[label="ConditionalExpression:exit\\nProperty:exit\\nObjectExpression:exit\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_3[label="Identifier (d)"];\n    initial->s1_1->s1_2->s1_4;\n    s1_1->s1_3->s1_4->final;\n}*/\n',
        'js',
      ),
    ).toEqual(['global', 'module xW@67>- bR@76>- cR@80>- dR@84>-'])
  })

  it("ESLint's code-path fixture optional-chaining--complex-1.js scopes as eslint-scope does", { meta: { steps: 1478 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_16;\ns1_1->s1_16;\ns1_2->s1_4->s1_5->s1_16;\ns1_6->s1_8->s1_16;\ns1_9->s1_11->s1_13;\ns1_16->final;\n*/\n\nobj?.[cond ? k1 : k2]?.[k3 || k4]?.(a1 && a2, b1 ?? b2).foo(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nChainExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="ConditionalExpression:enter\\nIdentifier (cond)"];\n    s1_3[label="Identifier (k1)"];\n    s1_5[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_6[label="LogicalExpression:enter\\nIdentifier (k3)"];\n    s1_7[label="Identifier (k4)"];\n    s1_8[label="LogicalExpression:exit\\nMemberExpression:exit"];\n    s1_9[label="LogicalExpression:enter\\nIdentifier (a1)"];\n    s1_10[label="Identifier (a2)"];\n    s1_11[label="LogicalExpression:exit\\nLogicalExpression:enter\\nIdentifier (b1)"];\n    s1_12[label="Identifier (b2)"];\n    s1_13[label="LogicalExpression:exit\\nCallExpression:exit\\nIdentifier (foo)\\nMemberExpression:exit\\nIdentifier (arg)\\nCallExpression:exit"];\n    s1_16[label="ChainExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_4[label="Identifier (k2)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_16;\n    s1_1->s1_16;\n    s1_2->s1_4->s1_5->s1_16;\n    s1_6->s1_8->s1_16;\n    s1_9->s1_11->s1_13;\n    s1_16->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module objR@198>- condR@204>- k1R@211>- k2R@216>- k3R@222>- k4R@228>- a1R@234>- a2R@240>- b1R@244>- b2R@250>- argR@258>-'])
  })

  it("ESLint's code-path fixture optional-chaining--complex-2.js scopes as eslint-scope does", { meta: { steps: 1478 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_16;\ns1_1->s1_16;\ns1_2->s1_4->s1_5->s1_16;\ns1_6->s1_8->s1_16;\ns1_9->s1_11->s1_13;\ns1_16->final;\n*/\n\n(obj?.[cond ? k1 : k2]?.[k3 || k4]?.(a1 && a2, b1 ?? b2)).foo(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nChainExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="ConditionalExpression:enter\\nIdentifier (cond)"];\n    s1_3[label="Identifier (k1)"];\n    s1_5[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_6[label="LogicalExpression:enter\\nIdentifier (k3)"];\n    s1_7[label="Identifier (k4)"];\n    s1_8[label="LogicalExpression:exit\\nMemberExpression:exit"];\n    s1_9[label="LogicalExpression:enter\\nIdentifier (a1)"];\n    s1_10[label="Identifier (a2)"];\n    s1_11[label="LogicalExpression:exit\\nLogicalExpression:enter\\nIdentifier (b1)"];\n    s1_12[label="Identifier (b2)"];\n    s1_13[label="LogicalExpression:exit\\nCallExpression:exit"];\n    s1_16[label="ChainExpression:exit\\nIdentifier (foo)\\nMemberExpression:exit\\nIdentifier (arg)\\nCallExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_4[label="Identifier (k2)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12->s1_13->s1_16;\n    s1_1->s1_16;\n    s1_2->s1_4->s1_5->s1_16;\n    s1_6->s1_8->s1_16;\n    s1_9->s1_11->s1_13;\n    s1_16->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module objR@199>- condR@205>- k1R@212>- k2R@217>- k3R@223>- k4R@229>- a1R@235>- a2R@241>- b1R@245>- b2R@251>- argR@260>-'])
  })

  it("ESLint's code-path fixture optional-chaining--complex-3.js scopes as eslint-scope does", { meta: { steps: 1541 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_10->s1_11->s1_12->s1_13->s1_14->s1_15->s1_16;\ns1_1->s1_10;\ns1_2->s1_4->s1_5->s1_10;\ns1_6->s1_8;\ns1_10->s1_16;\ns1_11->s1_13->s1_15;\ns1_16->final;\n*/\n\n(obj?.[cond ? k1 : k2]?.[k3 || k4])?.(a1 && a2, b1 ?? b2).foo(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nChainExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nCallExpression:enter\\nChainExpression:enter\\nMemberExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="ConditionalExpression:enter\\nIdentifier (cond)"];\n    s1_3[label="Identifier (k1)"];\n    s1_5[label="ConditionalExpression:exit\\nMemberExpression:exit"];\n    s1_6[label="LogicalExpression:enter\\nIdentifier (k3)"];\n    s1_7[label="Identifier (k4)"];\n    s1_8[label="LogicalExpression:exit\\nMemberExpression:exit"];\n    s1_10[label="ChainExpression:exit"];\n    s1_11[label="LogicalExpression:enter\\nIdentifier (a1)"];\n    s1_12[label="Identifier (a2)"];\n    s1_13[label="LogicalExpression:exit\\nLogicalExpression:enter\\nIdentifier (b1)"];\n    s1_14[label="Identifier (b2)"];\n    s1_15[label="LogicalExpression:exit\\nCallExpression:exit\\nIdentifier (foo)\\nMemberExpression:exit\\nIdentifier (arg)\\nCallExpression:exit"];\n    s1_16[label="ChainExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_4[label="Identifier (k2)"];\n    initial->s1_1->s1_2->s1_3->s1_5->s1_6->s1_7->s1_8->s1_10->s1_11->s1_12->s1_13->s1_14->s1_15->s1_16;\n    s1_1->s1_10;\n    s1_2->s1_4->s1_5->s1_10;\n    s1_6->s1_8;\n    s1_10->s1_16;\n    s1_11->s1_13->s1_15;\n    s1_16->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module objR@215>- condR@221>- k1R@228>- k2R@233>- k3R@239>- k4R@245>- a1R@252>- a2R@258>- b1R@262>- b2R@268>- argR@276>-'])
  })

  it("ESLint's code-path fixture optional-chaining--simple-1.js scopes as eslint-scope does", { meta: { steps: 502 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\n\nobj?.aaa.bbb(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nChainExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="Identifier (aaa)\\nMemberExpression:exit\\nIdentifier (bbb)\\nMemberExpression:exit\\nIdentifier (arg)\\nCallExpression:exit"];\n    s1_3[label="ChainExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module objR@61>- argR@74>-'])
  })

  it("ESLint's code-path fixture optional-chaining--simple-2.js scopes as eslint-scope does", { meta: { steps: 435 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\n\nobj.foo?.(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nChainExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)\\nIdentifier (foo)\\nMemberExpression:exit"];\n    s1_2[label="Identifier (arg)\\nCallExpression:exit"];\n    s1_3[label="ChainExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module objR@61>- argR@71>-'])
  })

  it("ESLint's code-path fixture optional-chaining--simple-3.js scopes as eslint-scope does", { meta: { steps: 502 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_7;\ns1_1->s1_7;\ns1_2->s1_7;\ns1_3->s1_7->final;\n*/\n\nobj?.aaa?.bbb?.(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nChainExpression:enter\\nCallExpression:enter\\nMemberExpression:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="Identifier (aaa)\\nMemberExpression:exit"];\n    s1_3[label="Identifier (bbb)\\nMemberExpression:exit"];\n    s1_4[label="Identifier (arg)\\nCallExpression:exit"];\n    s1_7[label="ChainExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_7;\n    s1_1->s1_7;\n    s1_2->s1_7;\n    s1_3->s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module objR@97>- argR@113>-'])
  })

  it("ESLint's code-path fixture optional-chaining--simple-4.js scopes as eslint-scope does", { meta: { steps: 431 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_3->final;\n*/\n\nfunc?.()(arg)\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nExpressionStatement:enter\\nChainExpression:enter\\nCallExpression:enter\\nCallExpression:enter\\nIdentifier (func)\\nCallExpression:exit"];\n    s1_2[label="Identifier (arg)\\nCallExpression:exit"];\n    s1_3[label="ChainExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_3->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module funcR@61>- argR@70>-'])
  })

  it("ESLint's code-path fixture switch--cases-1.js scopes as eslint-scope does", { meta: { steps: 1755 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\ns1_1->s1_4->s1_6->s1_7;\ns1_2->s1_13;\ns1_7->s1_13;\ns1_4->s1_7;\ns1_6->s1_9->s1_10;\ns1_9->s1_11->s1_12;\ns1_11->s1_13->final;\n*/\nswitch (a) {\n    case 0:\n        foo();\n        break;\n\n    case 1:\n    case 2:\n        bar();\n        break;\n\n    case 3:\n        hoge();\n    case 4:\n        fuga();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nLiteral (0)"];\n    s1_2[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nBreakStatement"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (hoge)"];\n    s1_12[label="ExpressionStatement\\nCallExpression\\nIdentifier (fuga)"];\n    s1_13[label="SwitchStatement:exit\\nProgram:exit"];\n    s1_4[label="SwitchCase\\nLiteral (1)"];\n    s1_6[label="SwitchCase\\nLiteral (2)"];\n    s1_9[label="SwitchCase\\nLiteral (3)"];\n    s1_11[label="SwitchCase\\nLiteral (4)"];\n    initial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\n    s1_1->s1_4->s1_6->s1_7;\n    s1_2->s1_13;\n    s1_7->s1_13;\n    s1_4->s1_7;\n    s1_6->s1_9->s1_10;\n    s1_9->s1_11->s1_12;\n    s1_11->s1_13->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@204>-', 'switch fooR@229>- barR@284>- hogeR@327>- fugaR@355>-'])
  })

  it("ESLint's code-path fixture switch--cases-and-default-1.js scopes as eslint-scope does", { meta: { steps: 1692 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\ns1_1->s1_4->s1_6->s1_7;\ns1_2->s1_13;\ns1_7->s1_13;\ns1_4->s1_7;\ns1_6->s1_9->s1_10;\ns1_9->s1_11->s1_12;\ns1_13->final;\n*/\n\nswitch (a) {\n    case 0:\n        foo();\n        break;\n\n    case 1:\n    case 2:\n        bar();\n        break;\n\n    case 3:\n        hoge();\n    default:\n        fuga();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nLiteral (0)"];\n    s1_2[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nBreakStatement"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (hoge)"];\n    s1_12[label="ExpressionStatement\\nCallExpression\\nIdentifier (fuga)"];\n    s1_13[label="SwitchStatement:exit\\nProgram:exit"];\n    s1_4[label="SwitchCase\\nLiteral (1)"];\n    s1_6[label="SwitchCase\\nLiteral (2)"];\n    s1_9[label="SwitchCase\\nLiteral (3)"];\n    s1_11[label="SwitchCase"];\n    initial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\n    s1_1->s1_4->s1_6->s1_7;\n    s1_2->s1_13;\n    s1_7->s1_13;\n    s1_4->s1_7;\n    s1_6->s1_9->s1_10;\n    s1_9->s1_11->s1_12;\n    s1_13->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@198>-', 'switch fooR@223>- barR@278>- hogeR@321>- fugaR@350>-'])
  })

  it("ESLint's code-path fixture switch--cases-and-default-2.js scopes as eslint-scope does", { meta: { steps: 1692 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\ns1_1->s1_4->s1_6->s1_7;\ns1_2->s1_13;\ns1_7->s1_13;\ns1_4->s1_7;\ns1_6->s1_9->s1_11->s1_12;\ns1_11->s1_10;\ns1_13->final;\n*/\n\nswitch (a) {\n    case 0:\n        foo();\n        break;\n\n    case 1:\n    case 2:\n        bar();\n        break;\n\n    default:\n        hoge();\n    case 3:\n        fuga();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nLiteral (0)"];\n    s1_2[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_7[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nBreakStatement"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_10[label="ExpressionStatement\\nCallExpression\\nIdentifier (hoge)"];\n    s1_12[label="ExpressionStatement\\nCallExpression\\nIdentifier (fuga)"];\n    s1_13[label="SwitchStatement:exit\\nProgram:exit"];\n    s1_4[label="SwitchCase\\nLiteral (1)"];\n    s1_6[label="SwitchCase\\nLiteral (2)"];\n    s1_9[label="SwitchCase"];\n    s1_11[label="SwitchCase\\nLiteral (3)"];\n    initial->s1_1->s1_2->s1_3->s1_7->s1_8->s1_10->s1_12->s1_13;\n    s1_1->s1_4->s1_6->s1_7;\n    s1_2->s1_13;\n    s1_7->s1_13;\n    s1_4->s1_7;\n    s1_6->s1_9->s1_11->s1_12;\n    s1_11->s1_10;\n    s1_13->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@199>-', 'switch fooR@224>- barR@279>- hogeR@323>- fugaR@351>-'])
  })

  it("ESLint's code-path fixture switch--cases-and-default-3.js scopes as eslint-scope does", { meta: { steps: 1485 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_9->s1_10->s1_12->s1_13;\ns1_1->s1_4->s1_6->s1_8->s1_9;\ns1_2->s1_13;\ns1_9->s1_13;\ns1_6->s1_9;\ns1_8->s1_11->s1_12;\ns1_11->s1_9;\ns1_13->final;\n*/\n\nswitch (a) {\n    case 0:\n        foo();\n        break;\n\n    default:\n    case 1:\n    case 2:\n        bar();\n        break;\n\n    case 3:\n        fuga();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nLiteral (0)"];\n    s1_2[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_9[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nBreakStatement"];\n    s1_10[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_12[label="ExpressionStatement\\nCallExpression\\nIdentifier (fuga)"];\n    s1_13[label="SwitchStatement:exit\\nProgram:exit"];\n    s1_4[label="SwitchCase"];\n    s1_6[label="SwitchCase\\nLiteral (1)"];\n    s1_8[label="SwitchCase\\nLiteral (2)"];\n    s1_11[label="SwitchCase\\nLiteral (3)"];\n    initial->s1_1->s1_2->s1_3->s1_9->s1_10->s1_12->s1_13;\n    s1_1->s1_4->s1_6->s1_8->s1_9;\n    s1_2->s1_13;\n    s1_9->s1_13;\n    s1_6->s1_9;\n    s1_8->s1_11->s1_12;\n    s1_11->s1_9;\n    s1_13->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@192>-', 'switch fooR@217>- barR@285>- fugaR@328>-'])
  })

  it("ESLint's code-path fixture switch--default-only-1.js scopes as eslint-scope does", { meta: { steps: 234 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->final;\n*/\nswitch (a) {\n    default:\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@44>-', 'switch'])
  })

  it("ESLint's code-path fixture switch--default-only-2.js scopes as eslint-scope does", { meta: { steps: 504 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_4;\ns1_1->s1_4->final;\n*/\nswitch (a) {\n    default:\n        foo();\n        break;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_2[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_4[label="SwitchStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_4;\n    s1_1->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@68>-', 'switch fooR@94>-'])
  })

  it("ESLint's code-path fixture switch--empty.js scopes as eslint-scope does", { meta: { steps: 171 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->final;\n*/\nswitch (a) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@44>-', 'switch'])
  })

  it("ESLint's code-path fixture switch--precedence.js scopes as eslint-scope does", { meta: { steps: 8039, stepsReason: "ESLint's fixture is copied whole for parity, and its many switches are the precedence under test" } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3->s2_9->s2_10->s2_12->s2_13->s2_15->s2_16->s2_17->s2_19->s2_20->s2_21->s2_23->s2_24->s2_25->s2_27->s2_28->s2_30->s2_31->s2_39->s2_40->s2_52->s2_53->s2_59->s2_60->s2_64->s2_65->s2_71->s2_72->s2_73->s2_75->s2_76->s2_78->s2_79->s2_81->s2_82->s2_83->s2_84->s2_85->s2_87->s2_88->s2_89->s2_90;\ns2_1->s2_4->s2_6->s2_8->s2_9;\ns2_15->s2_18->s2_19;\ns2_23->s2_26->s2_27;\ns2_81->s2_84;\ns2_4->s2_9;\ns2_6->s2_9;\ns2_8->s2_11->s2_12;\ns2_18->s2_21;\ns2_26->s2_29->s2_30;\ns2_11->s2_14->s2_15;\ns2_29->s2_32->s2_34->s2_36->s2_38->s2_39;\ns2_14->s2_22->s2_23;\ns2_32->s2_39;\ns2_34->s2_39;\ns2_36->s2_39;\ns2_38->s2_41->s2_43->s2_45->s2_47->s2_49->s2_51->s2_52;\ns2_22->s2_74->s2_75;\ns2_41->s2_52;\ns2_43->s2_52;\ns2_45->s2_52;\ns2_47->s2_52;\ns2_49->s2_52;\ns2_51->s2_54->s2_56->s2_58->s2_59;\ns2_74->s2_77->s2_78;\ns2_54->s2_59;\ns2_56->s2_59;\ns2_58->s2_61->s2_63->s2_64;\ns2_77->s2_80->s2_81;\ns2_61->s2_64;\ns2_63->s2_66->s2_68->s2_70->s2_71;\ns2_80->s2_86->s2_87;\ns2_66->s2_71;\ns2_68->s2_71;\ns2_70->s2_73;\ns2_86->s2_89;\ns2_2->final;\ns2_9->final;\ns2_12->final;\ns2_16->final;\ns2_19->final;\ns2_24->final;\ns2_27->final;\ns2_30->final;\ns2_39->final;\ns2_52->final;\ns2_59->final;\ns2_64->final;\ns2_71->final;\ns2_75->final;\ns2_78->final;\ns2_82->final;\ns2_84->final;\ns2_87->final;\ns2_89->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\nfunction precedence(node) {\n    switch (node.type) {\n        case "SequenceExpression":\n            return 0;\n\n        case "AssignmentExpression":\n        case "ArrowFunctionExpression":\n        case "YieldExpression":\n            return 1;\n\n        case "ConditionalExpression":\n            return 3;\n\n        case "LogicalExpression":\n            switch (node.operator) {\n                case "||":\n                    return 4;\n                case "&&":\n                    return 5;\n                // no default\n            }\n\n            /* falls through */\n        case "BinaryExpression":\n            switch (node.operator) {\n                case "|":\n                    return 6;\n                case "^":\n                    return 7;\n                case "&":\n                    return 8;\n                case "==":\n                case "!=":\n                case "===":\n                case "!==":\n                    return 9;\n                case "<":\n                case "<=":\n                case ">":\n                case ">=":\n                case "in":\n                case "instanceof":\n                    return 10;\n                case "<<":\n                case ">>":\n                case ">>>":\n                    return 11;\n                case "+":\n                case "-":\n                    return 12;\n                case "*":\n                case "/":\n                case "%":\n                    return 13;\n                // no default\n            }\n            /* falls through */\n        case "UnaryExpression":\n            return 14;\n        case "UpdateExpression":\n            return 15;\n        case "CallExpression":\n            // IIFE is allowed to have parens in any position (#655)\n            if (node.callee.type === "FunctionExpression") {\n                return -1;\n            }\n            return 16;\n        case "NewExpression":\n            return 17;\n        // no default\n    }\n    return 18;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionDeclaration\\nIdentifier (precedence)\\nIdentifier (node)\\nBlockStatement\\nSwitchStatement\\nMemberExpression\\nIdentifier (node)\\nIdentifier (type)\\nSwitchCase\\nLiteral (SequenceExpression)"];\n    s2_2[label="ReturnStatement\\nLiteral (0)"];\n    s2_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_9[label="ReturnStatement\\nLiteral (1)"];\n    s2_10[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_12[label="ReturnStatement\\nLiteral (3)"];\n    s2_13[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_15[label="SwitchStatement\\nMemberExpression\\nIdentifier (node)\\nIdentifier (operator)\\nSwitchCase\\nLiteral (||)"];\n    s2_16[label="ReturnStatement\\nLiteral (4)"];\n    s2_17[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_19[label="ReturnStatement\\nLiteral (5)"];\n    s2_20[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_21[label="SwitchStatement:exit\\nSwitchCase:exit"];\n    s2_23[label="SwitchStatement\\nMemberExpression\\nIdentifier (node)\\nIdentifier (operator)\\nSwitchCase\\nLiteral (|)"];\n    s2_24[label="ReturnStatement\\nLiteral (6)"];\n    s2_25[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_27[label="ReturnStatement\\nLiteral (7)"];\n    s2_28[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_30[label="ReturnStatement\\nLiteral (8)"];\n    s2_31[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_39[label="ReturnStatement\\nLiteral (9)"];\n    s2_40[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_52[label="ReturnStatement\\nLiteral (10)"];\n    s2_53[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_59[label="ReturnStatement\\nLiteral (11)"];\n    s2_60[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_64[label="ReturnStatement\\nLiteral (12)"];\n    s2_65[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_71[label="ReturnStatement\\nLiteral (13)"];\n    s2_72[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_73[label="SwitchStatement:exit\\nSwitchCase:exit"];\n    s2_75[label="ReturnStatement\\nLiteral (14)"];\n    s2_76[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_78[label="ReturnStatement\\nLiteral (15)"];\n    s2_79[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_81[label="IfStatement\\nBinaryExpression\\nMemberExpression\\nMemberExpression\\nIdentifier (node)\\nIdentifier (callee)\\nIdentifier (type)\\nLiteral (FunctionExpression)"];\n    s2_82[label="BlockStatement\\nReturnStatement\\nUnaryExpression\\nLiteral (1)"];\n    s2_83[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s2_84[label="ReturnStatement\\nLiteral (16)"];\n    s2_85[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_87[label="ReturnStatement\\nLiteral (17)"];\n    s2_88[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s2_89[label="ReturnStatement\\nLiteral (18)"];\n    s2_90[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit\\nFunctionDeclaration:exit"];\n    s2_4[label="SwitchCase\\nLiteral (AssignmentExpression)"];\n    s2_6[label="SwitchCase\\nLiteral (ArrowFunctionExpression)"];\n    s2_8[label="SwitchCase\\nLiteral (YieldExpression)"];\n    s2_18[label="SwitchCase\\nLiteral (&&)"];\n    s2_26[label="SwitchCase\\nLiteral (^)"];\n    s2_11[label="SwitchCase\\nLiteral (ConditionalExpression)"];\n    s2_29[label="SwitchCase\\nLiteral (&)"];\n    s2_14[label="SwitchCase\\nLiteral (LogicalExpression)"];\n    s2_32[label="SwitchCase\\nLiteral (==)"];\n    s2_34[label="SwitchCase\\nLiteral (!=)"];\n    s2_36[label="SwitchCase\\nLiteral (===)"];\n    s2_38[label="SwitchCase\\nLiteral (!==)"];\n    s2_22[label="SwitchCase\\nLiteral (BinaryExpression)"];\n    s2_41[label="SwitchCase\\nLiteral (<)"];\n    s2_43[label="SwitchCase\\nLiteral (<=)"];\n    s2_45[label="SwitchCase\\nLiteral (>)"];\n    s2_47[label="SwitchCase\\nLiteral (>=)"];\n    s2_49[label="SwitchCase\\nLiteral (in)"];\n    s2_51[label="SwitchCase\\nLiteral (instanceof)"];\n    s2_74[label="SwitchCase\\nLiteral (UnaryExpression)"];\n    s2_54[label="SwitchCase\\nLiteral (<<)"];\n    s2_56[label="SwitchCase\\nLiteral (>>)"];\n    s2_58[label="SwitchCase\\nLiteral (>>>)"];\n    s2_77[label="SwitchCase\\nLiteral (UpdateExpression)"];\n    s2_61[label="SwitchCase\\nLiteral (+)"];\n    s2_63[label="SwitchCase\\nLiteral (-)"];\n    s2_80[label="SwitchCase\\nLiteral (CallExpression)"];\n    s2_66[label="SwitchCase\\nLiteral (*)"];\n    s2_68[label="SwitchCase\\nLiteral (/)"];\n    s2_70[label="SwitchCase\\nLiteral (%)"];\n    s2_86[label="SwitchCase\\nLiteral (NewExpression)"];\n    initial->s2_1->s2_2->s2_3->s2_9->s2_10->s2_12->s2_13->s2_15->s2_16->s2_17->s2_19->s2_20->s2_21->s2_23->s2_24->s2_25->s2_27->s2_28->s2_30->s2_31->s2_39->s2_40->s2_52->s2_53->s2_59->s2_60->s2_64->s2_65->s2_71->s2_72->s2_73->s2_75->s2_76->s2_78->s2_79->s2_81->s2_82->s2_83->s2_84->s2_85->s2_87->s2_88->s2_89->s2_90;\n    s2_1->s2_4->s2_6->s2_8->s2_9;\n    s2_15->s2_18->s2_19;\n    s2_23->s2_26->s2_27;\n    s2_81->s2_84;\n    s2_4->s2_9;\n    s2_6->s2_9;\n    s2_8->s2_11->s2_12;\n    s2_18->s2_21;\n    s2_26->s2_29->s2_30;\n    s2_11->s2_14->s2_15;\n    s2_29->s2_32->s2_34->s2_36->s2_38->s2_39;\n    s2_14->s2_22->s2_23;\n    s2_32->s2_39;\n    s2_34->s2_39;\n    s2_36->s2_39;\n    s2_38->s2_41->s2_43->s2_45->s2_47->s2_49->s2_51->s2_52;\n    s2_22->s2_74->s2_75;\n    s2_41->s2_52;\n    s2_43->s2_52;\n    s2_45->s2_52;\n    s2_47->s2_52;\n    s2_49->s2_52;\n    s2_51->s2_54->s2_56->s2_58->s2_59;\n    s2_74->s2_77->s2_78;\n    s2_54->s2_59;\n    s2_56->s2_59;\n    s2_58->s2_61->s2_63->s2_64;\n    s2_77->s2_80->s2_81;\n    s2_61->s2_64;\n    s2_63->s2_66->s2_68->s2_70->s2_71;\n    s2_80->s2_86->s2_87;\n    s2_66->s2_71;\n    s2_68->s2_71;\n    s2_70->s2_73;\n    s2_86->s2_89;\n    s2_2->final;\n    s2_9->final;\n    s2_12->final;\n    s2_16->final;\n    s2_19->final;\n    s2_24->final;\n    s2_27->final;\n    s2_30->final;\n    s2_39->final;\n    s2_52->final;\n    s2_59->final;\n    s2_64->final;\n    s2_71->final;\n    s2_75->final;\n    s2_78->final;\n    s2_82->final;\n    s2_84->final;\n    s2_87->final;\n    s2_89->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'function nodeR@1365>Parameter@1345', 'switch nodeR@1683>Parameter@1345 nodeR@1944>Parameter@1345 nodeR@3076>Parameter@1345', 'switch', 'switch', 'block'])
  })

  it("ESLint's code-path fixture switch--single-case-1.js scopes as eslint-scope does", { meta: { steps: 297 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->final;\n*/\nswitch (a) {\n    case 0:\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nLiteral (0)"];\n    s1_3[label="SwitchStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@50>-', 'switch'])
  })

  it("ESLint's code-path fixture switch--single-case-2.js scopes as eslint-scope does", { meta: { steps: 567 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_4;\ns1_2->s1_4->final;\n*/\nswitch (a) {\n    case 0:\n        foo();\n        break;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nSwitchStatement\\nIdentifier (a)\\nSwitchCase\\nLiteral (0)"];\n    s1_2[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nSwitchCase:exit"];\n    s1_4[label="SwitchStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_4;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@86>-', 'switch fooR@111>-'])
  })

  it("ESLint's code-path fixture try--generator-yield-finally-1.js scopes as eslint-scope does", { meta: { steps: 1405 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3->s2_4->s2_6;\ns2_1->s2_3;\ns2_2->s2_6;\ns2_3->s2_7;\ns2_4->s2_7;\ns2_1->s2_7->final;\ns2_6->final;\ns2_7->thrown;\n*/\n/*expected\ninitial->s1_1->final;\n*/\n\nfunction* generator() {\n    try {\n        yield 1;\n        foo();\n    } catch (err) {\n        bar(err);\n    } finally {\n        baz();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s2_1[label="FunctionDeclaration:enter\\nIdentifier (generator)\\nBlockStatement:enter\\nTryStatement:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nYieldExpression:enter\\nLiteral (1)"];\n    s2_2[label="YieldExpression:exit\\nExpressionStatement:exit\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s2_3[label="CatchClause:enter\\nIdentifier (err)\\nBlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)\\nIdentifier (err)"];\n    s2_4[label="CallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nCatchClause:exit"];\n    s2_6[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (baz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nTryStatement:exit\\nBlockStatement:exit\\nFunctionDeclaration:exit"];\n    s2_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (baz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s2_1->s2_2->s2_3->s2_4->s2_6;\n    s2_1->s2_3;\n    s2_2->s2_6;\n    s2_3->s2_7;\n    s2_4->s2_7;\n    s2_1->s2_7->final;\n    s2_6->final;\n    s2_7->thrown;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program:enter\\nFunctionDeclaration\\nProgram:exit"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'function', 'block fooR@243>-', 'catch', 'block barR@278>- errR@282>CatchClause@263', 'block bazR@312>-'])
  })

  it("ESLint's code-path fixture try--try-catch-1.js scopes as eslint-scope does", { meta: { steps: 708 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_3;\ns1_2->s1_4->final;\n*/\n\ntry {\n    foo();\n} catch (err) {\n    bar();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_2[label="CallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause\\nIdentifier (err)\\nBlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    s1_4[label="TryStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_3;\n    s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'block fooR@89>-', 'catch', 'block barR@116>-'])
  })

  it("ESLint's code-path fixture try--try-catch-2.js scopes as eslint-scope does", { meta: { steps: 634 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5;\ns1_1->s1_3;\ns1_2->s1_5->final;\ns1_3->thrown;\n*/\n\ntry {\n    foo();\n} catch (err) {\n    throw err;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_2[label="CallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause\\nIdentifier (err)\\nBlockStatement\\nThrowStatement\\nIdentifier (err)"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_5[label="TryStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5;\n    s1_1->s1_3;\n    s1_2->s1_5->final;\n    s1_3->thrown;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'block fooR@109>-', 'catch', 'block errR@142>CatchClause@125'])
  })

  it("ESLint's code-path fixture try--try-catch-4.js scopes as eslint-scope does", { meta: { steps: 1196 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12;\ns1_1->s1_5;\ns1_3->s1_6;\ns1_5->s1_9;\ns1_6->s1_10;\ns1_7->s1_10;\ns1_9->s1_12;\ns1_1->s1_6;\ns1_12->final;\ns1_10->thrown;\n*/\n\ntry {\n    try {\n        if (a) {\n            throw err;\n        }\n    } catch (err) {\n        throw err;\n    }\n} catch (err) {\n    throw err;\n}\n\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nTryStatement\\nBlockStatement\\nIfStatement\\nIdentifier (a)"];\n    s1_3[label="BlockStatement\\nThrowStatement\\nIdentifier (err)"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_5[label="IfStatement:exit\\nBlockStatement:exit"];\n    s1_6[label="CatchClause\\nIdentifier (err)\\nBlockStatement\\nThrowStatement\\nIdentifier (err)"];\n    s1_7[label="ThrowStatement:exit"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_9[label="TryStatement:exit\\nBlockStatement:exit"];\n    s1_10[label="CatchClause\\nIdentifier (err)\\nBlockStatement\\nThrowStatement\\nIdentifier (err)"];\n    s1_11[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_12[label="TryStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_12;\n    s1_1->s1_5;\n    s1_3->s1_6;\n    s1_5->s1_9;\n    s1_6->s1_10;\n    s1_7->s1_10;\n    s1_9->s1_12;\n    s1_1->s1_6;\n    s1_12->final;\n    s1_10->thrown;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'block', 'block aR@237>-', 'block errR@260>-', 'catch', 'block errR@309>CatchClause@288', 'catch', 'block errR@346>CatchClause@329'])
  })

  it("ESLint's code-path fixture try--try-catch-finally-1.js scopes as eslint-scope does", { meta: { steps: 1183 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;\n*/\n\ntry {\n    foo();\n} catch (err) {\n    bar();\n} finally {\n    baz();\n}\n\nlast();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program:enter\\nTryStatement:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (foo)"];\n    s1_2[label="CallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause:enter\\nIdentifier (err)\\nBlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (bar)"];\n    s1_4[label="CallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_6[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (baz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nTryStatement:exit\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (last)\\nCallExpression:exit\\nExpressionStatement:exit\\nProgram:exit"];\n    s1_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nIdentifier (baz)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_6;\n    s1_3->s1_7;\n    s1_4->s1_7;\n    s1_6->final;\n    s1_7->thrown;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module lastR@199>-', 'block fooR@139>-', 'catch', 'block barR@166>-', 'block bazR@189>-'])
  })

  it("ESLint's code-path fixture try--try-finally-1.js scopes as eslint-scope does", { meta: { steps: 838 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3;\ns1_1->s1_4;\ns1_2->s1_4;\ns1_3->final;\ns1_4->thrown;\n*/\n\ntry {\n    foo();\n} finally {\n    bar();\n}\n\nlast();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_2[label="CallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nExpressionStatement\\nCallExpression\\nIdentifier (last)"];\n    s1_4[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3;\n    s1_1->s1_4;\n    s1_2->s1_4;\n    s1_3->final;\n    s1_4->thrown;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module lastR@136>-', 'block fooR@103>-', 'block barR@126>-'])
  })

  it("ESLint's code-path fixture try--try-finally-3.js scopes as eslint-scope does", { meta: { steps: 775 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4;\ns1_1->s1_5;\ns1_2->s1_5;\ns1_3->s1_5->thrown;\n*/\n\ntry {\n    throw err;\n} finally {\n    bar();\n}\n\nlast();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nThrowStatement\\nIdentifier (err)"];\n    s1_2[label="ThrowStatement:exit"];\n    s1_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)\\nExpressionStatement\\nCallExpression\\nIdentifier (last)"];\n    s1_5[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4;\n    s1_1->s1_5;\n    s1_2->s1_5;\n    s1_3->s1_5->thrown;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module lastR@139>-', 'block errR@108>-', 'block barR@129>-'])
  })

  it("ESLint's code-path fixture try--try-with-for-inof-1.js scopes as eslint-scope does", { meta: { steps: 616 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_2->s1_5->s1_2;\ns1_3->s1_6->s1_7->s1_8;\ns1_5->s1_6;\ns1_3->s1_7;\ns1_6->s1_8->final;\n*/\n\ntry {\n    for (let x of xs) {\n    }\n} catch (err) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nForOfStatement"];\n    s1_3[label="Identifier (xs)\\nIdentifier:exit (xs)"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (x)\\nIdentifier:exit (x)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_5[label="BlockStatement\\nBlockStatement:exit"];\n    s1_6[label="ForOfStatement:exit\\nBlockStatement:exit"];\n    s1_7[label="CatchClause\\nIdentifier (err)\\nBlockStatement\\nIdentifier:exit (err)\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_8[label="TryStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_3->s1_2->s1_5->s1_2;\n    s1_3->s1_6->s1_7->s1_8;\n    s1_5->s1_6;\n    s1_3->s1_7;\n    s1_6->s1_8->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'block', 'for xW@140>Variable@140 xsR@145>-', 'block', 'catch', 'block'])
  })

  it("ESLint's code-path fixture try--try-with-for-inof-2.js scopes as eslint-scope does", { meta: { steps: 683 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_3->s1_4->s1_2->s1_5->s1_2;\ns1_3->s1_7->s1_8;\ns1_4->s1_6->s1_7;\ns1_5->s1_6->s1_8->final;\n*/\n\ntry {\n    for (let x of obj.xs) {\n    }\n} catch (err) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nTryStatement\\nBlockStatement\\nForOfStatement"];\n    s1_3[label="MemberExpression\\nIdentifier (obj)\\nIdentifier:exit (obj)"];\n    s1_4[label="Identifier (xs)\\nIdentifier:exit (xs)\\nMemberExpression:exit"];\n    s1_2[label="VariableDeclaration\\nVariableDeclarator\\nIdentifier (x)\\nIdentifier:exit (x)\\nVariableDeclarator:exit\\nVariableDeclaration:exit"];\n    s1_5[label="BlockStatement\\nBlockStatement:exit"];\n    s1_7[label="CatchClause\\nIdentifier (err)\\nBlockStatement\\nIdentifier:exit (err)\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_8[label="TryStatement:exit\\nProgram:exit"];\n    s1_6[label="ForOfStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_3->s1_4->s1_2->s1_5->s1_2;\n    s1_3->s1_7->s1_8;\n    s1_4->s1_6->s1_7;\n    s1_5->s1_6->s1_8->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'block', 'for xW@140>Variable@140 objR@145>-', 'block', 'catch', 'block'])
  })

  it("ESLint's code-path fixture try-catch-finally-identifier-reference.js scopes as eslint-scope does", { meta: { steps: 1222 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;\n*/\n\nlet foo;\n\ntry {\n    foo = "Hello";\n} catch (err) {\n    foo = "World";\n} finally {\n\tconsole.log("Done");\n}\n\n/*DOT\n    digraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program:enter\\nVariableDeclaration:enter\\nVariableDeclarator:enter\\nIdentifier (foo)\\nVariableDeclarator:exit\\nVariableDeclaration:exit\\nTryStatement:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (foo)"];\n    s1_2[label="Literal (Hello)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause:enter\\nIdentifier (err)\\nBlockStatement:enter\\nExpressionStatement:enter\\nAssignmentExpression:enter\\nIdentifier (foo)"];\n    s1_4[label="Literal (World)\\nAssignmentExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_6[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nTryStatement:exit\\nProgram:exit"];\n    s1_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_6;\n    s1_3->s1_7;\n    s1_4->s1_7;\n    s1_6->final;\n    s1_7->thrown;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'block fooW@149>Variable@133', 'catch', 'block fooW@184>Variable@133', 'block consoleR@212>-'])
  })

  it("ESLint's code-path fixture try-catch-finally-import-expression.js scopes as eslint-scope does", { meta: { steps: 1196 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;\n*/\n\ntry {\n    await import("./foo.js");\n} catch (err) {\n    await import("./bar.js");\n} finally {\n\tconsole.log("Done");\n}\n\n/*DOT\n    digraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program:enter\\nTryStatement:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nAwaitExpression:enter\\nImportExpression:enter\\nLiteral (./foo.js)"];\n    s1_2[label="ImportExpression:exit\\nAwaitExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause:enter\\nIdentifier (err)\\nBlockStatement:enter\\nExpressionStatement:enter\\nAwaitExpression:enter\\nImportExpression:enter\\nLiteral (./bar.js)"];\n    s1_4[label="ImportExpression:exit\\nAwaitExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_6[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nTryStatement:exit\\nProgram:exit"];\n    s1_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_6;\n    s1_3->s1_7;\n    s1_4->s1_7;\n    s1_6->final;\n    s1_7->thrown;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'block', 'catch', 'block', 'block consoleR@224>-'])
  })

  it("ESLint's code-path fixture try-catch-finally-member-expression.js scopes as eslint-scope does", { meta: { steps: 1119 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;\n*/\n\ntry {\n    obj.foo;\n} catch (err) {\n    obj.bar;\n} finally {\n\tconsole.log("Done");\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program:enter\\nTryStatement:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_2[label="Identifier (foo)\\nMemberExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause:enter\\nIdentifier (err)\\nBlockStatement:enter\\nExpressionStatement:enter\\nMemberExpression:enter\\nIdentifier (obj)"];\n    s1_4[label="Identifier (bar)\\nMemberExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_6[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nTryStatement:exit\\nProgram:exit"];\n    s1_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_6;\n    s1_3->s1_7;\n    s1_4->s1_7;\n    s1_6->final;\n    s1_7->thrown;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'block objR@139>-', 'catch', 'block objR@168>-', 'block consoleR@190>-'])
  })

  it("ESLint's code-path fixture try-catch-finally-new-expression.js scopes as eslint-scope does", { meta: { steps: 1111 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_6;\ns1_1->s1_3;\ns1_2->s1_6;\ns1_3->s1_7;\ns1_4->s1_7;\ns1_6->final;\ns1_7->thrown;\n*/\n\ntry {\n    new Foo();\n} catch (err) {\n\tnew Bar();\n} finally {\n\tconsole.log("Done");\n}\n\n/*DOT\n    digraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    thrown[label="✘",shape=circle,width=0.3,height=0.3,fixedsize=true];\n    s1_1[label="Program:enter\\nTryStatement:enter\\nBlockStatement:enter\\nExpressionStatement:enter\\nNewExpression:enter\\nIdentifier (Foo)"];\n    s1_2[label="NewExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    s1_3[label="CatchClause:enter\\nIdentifier (err)\\nBlockStatement:enter\\nExpressionStatement:enter\\nNewExpression:enter\\nIdentifier (Bar)"];\n    s1_4[label="NewExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nCatchClause:exit"];\n    s1_6[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit\\nTryStatement:exit\\nProgram:exit"];\n    s1_7[label="BlockStatement:enter\\nExpressionStatement:enter\\nCallExpression:enter\\nMemberExpression:enter\\nIdentifier (console)\\nIdentifier (log)\\nMemberExpression:exit\\nLiteral (Done)\\nCallExpression:exit\\nExpressionStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_6;\n    s1_1->s1_3;\n    s1_2->s1_6;\n    s1_3->s1_7;\n    s1_4->s1_7;\n    s1_6->final;\n    s1_7->thrown;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'block FooR@143>-', 'catch', 'block BarR@171>-', 'block consoleR@191>-'])
  })

  it("ESLint's code-path fixture unreachable-controls.js scopes as eslint-scope does", { meta: { steps: 823 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s2_1->s2_2->s2_3->s2_4->s2_3;\ns2_4->s2_5;\ns2_1->final;\n*/\n/*expected\ninitial->s1_1->final;\n*/\nfunction foo() {\n    return;\n\n    // Unreachable control statements.\n    return;\n    throw new Error();\n    while (true) {\n        continue;\n        break;\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s2_1[label="FunctionDeclaration\\nIdentifier (foo)\\nBlockStatement\\nReturnStatement"];\n    s2_2[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nReturnStatement\\nThrowStatement\\nNewExpression\\nIdentifier (Error)\\nWhileStatement"];\n    s2_3[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nLiteral (true)"];\n    s2_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement\\nContinueStatement\\nBreakStatement"];\n    s2_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nWhileStatement:exit\\nBlockStatement:exit\\nFunctionDeclaration:exit"];\n    initial->s2_1->s2_2->s2_3->s2_4->s2_3;\n    s2_4->s2_5;\n    s2_1->final;\n}\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nFunctionDeclaration"];\n    initial->s1_1->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module', 'function ErrorR@209>-', 'block'])
  })

  it("ESLint's code-path fixture while--break-always.js scopes as eslint-scope does", { meta: { steps: 502 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\ns1_3->s1_5->final;\n*/\nwhile (a) {\n    foo();\n    break;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nBreakStatement"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_5;\n    s1_3->s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@85>-', 'block fooR@94>-'])
  })

  it("ESLint's code-path fixture while--break-label.js scopes as eslint-scope does", { meta: { steps: 1448 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_4;\ns1_2->s1_13;\ns1_4->s1_12->s1_2;\ns1_5->s1_8;\ns1_6->s1_13;\ns1_8->s1_11;\ns1_9->s1_12;\ns1_13->final;\n*/\nA: while (a) {\n    B: while (b) {\n        if (c) {\n            break A;\n        }\n        if (d) {\n            break B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nWhileStatement"];\n    s1_4[label="Identifier (b)"];\n    s1_5[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_6[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_7[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_8[label="IfStatement\\nIdentifier (d)"];\n    s1_9[label="BlockStatement\\nBreakStatement\\nIdentifier (B)"];\n    s1_10[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_11[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_13[label="WhileStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_12[label="WhileStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_11->s1_4;\n    s1_2->s1_13;\n    s1_4->s1_12->s1_2;\n    s1_5->s1_8;\n    s1_6->s1_13;\n    s1_8->s1_11;\n    s1_9->s1_12;\n    s1_13->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@204>-', 'block bR@223>-', 'block cR@240>- dR@288>- fooR@332>-', 'block', 'block'])
  })

  it("ESLint's code-path fixture while--break-nest-2.js scopes as eslint-scope does", { meta: { steps: 1387 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_2->s1_11;\ns1_3->s1_6;\ns1_4->s1_11;\ns1_6->s1_9;\ns1_7->s1_10;\ns1_11->final;\n*/\nwhile (a) {\n    A: {\n        if (b) {\n            break;\n        }\n        if (c) {\n            break A;\n        }\n        foo();\n    }\n}\n\nbar();\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nLabeledStatement\\nIdentifier (A)\\nBlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="IfStatement\\nIdentifier (c)"];\n    s1_7[label="BlockStatement\\nBreakStatement\\nIdentifier (A)"];\n    s1_8[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_9[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_10[label="LabeledStatement:exit\\nBlockStatement:exit"];\n    s1_11[label="ExpressionStatement\\nCallExpression\\nIdentifier (bar)"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_9->s1_10->s1_2->s1_11;\n    s1_3->s1_6;\n    s1_4->s1_11;\n    s1_6->s1_9;\n    s1_7->s1_10;\n    s1_11->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@168>- barR@300>-', 'block', 'block bR@194>- cR@240>- fooR@284>-', 'block', 'block'])
  })

  it("ESLint's code-path fixture while--break-nest.js scopes as eslint-scope does", { meta: { steps: 932 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_4;\ns1_2->s1_10;\ns1_4->s1_9->s1_2;\ns1_5->s1_8;\ns1_6->s1_9;\ns1_10->final;\n*/\nwhile (a) {\n    while (b) {\n        if (c) {\n            break;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nWhileStatement"];\n    s1_4[label="Identifier (b)"];\n    s1_5[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_6[label="BlockStatement\\nBreakStatement"];\n    s1_7[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_8[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_10[label="WhileStatement:exit\\nProgram:exit"];\n    s1_9[label="WhileStatement:exit\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_7->s1_8->s1_4;\n    s1_2->s1_10;\n    s1_4->s1_9->s1_2;\n    s1_5->s1_8;\n    s1_6->s1_9;\n    s1_10->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@153>-', 'block bR@169>-', 'block cR@186>- fooR@228>-', 'block'])
  })

  it("ESLint's code-path fixture while--break-simple.js scopes as eslint-scope does", { meta: { steps: 712 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\ns1_3->s1_6;\ns1_4->s1_7->final;\n*/\nwhile (a) {\n    if (b) {\n        break;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nBreakStatement"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_7;\n    s1_3->s1_6;\n    s1_4->s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@109>-', 'block bR@122>- fooR@152>-', 'block'])
  })

  it("ESLint's code-path fixture while--continue-always.js scopes as eslint-scope does", { meta: { steps: 502 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_5;\ns1_3->s1_4->s1_2;\ns1_5->final;\n*/\nwhile (a) {\n    foo();\n    continue;\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)\\nContinueStatement"];\n    s1_5[label="WhileStatement:exit\\nProgram:exit"];\n    s1_4[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_5;\n    s1_3->s1_4->s1_2;\n    s1_5->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@91>-', 'block fooR@100>-'])
  })

  it("ESLint's code-path fixture while--continue-label.js scopes as eslint-scope does", { meta: { steps: 1450 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_13;\ns1_4->s1_12->s1_2;\ns1_5->s1_8->s1_9->s1_4;\ns1_6->s1_7->s1_8->s1_11->s1_4;\ns1_9->s1_10->s1_11;\ns1_13->final;\n*/\nA: while (a) {\n    B: while (b) {\n        if (c) {\n            continue A;\n        }\n        if (d) {\n            continue B;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nLabeledStatement\\nIdentifier (A)\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nLabeledStatement\\nIdentifier (B)\\nWhileStatement"];\n    s1_4[label="Identifier (b)"];\n    s1_5[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_6[label="BlockStatement\\nContinueStatement\\nIdentifier (A)"];\n    s1_13[label="WhileStatement:exit\\nLabeledStatement:exit\\nProgram:exit"];\n    s1_12[label="WhileStatement:exit\\nLabeledStatement:exit\\nBlockStatement:exit"];\n    s1_8[label="IfStatement\\nIdentifier (d)"];\n    s1_9[label="BlockStatement\\nContinueStatement\\nIdentifier (B)"];\n    s1_7[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    s1_11[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_10[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_2->s1_13;\n    s1_4->s1_12->s1_2;\n    s1_5->s1_8->s1_9->s1_4;\n    s1_6->s1_7->s1_8->s1_11->s1_4;\n    s1_9->s1_10->s1_11;\n    s1_13->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@190>-', 'block bR@209>-', 'block cR@226>- dR@277>- fooR@324>-', 'block', 'block'])
  })

  it("ESLint's code-path fixture while--continue-nest.js scopes as eslint-scope does", { meta: { steps: 932 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_4;\ns1_2->s1_10;\ns1_4->s1_9->s1_2;\ns1_5->s1_8->s1_4;\ns1_6->s1_7->s1_8;\ns1_10->final;\n*/\nwhile (a) {\n    while (b) {\n        if (c) {\n            continue;\n        }\n        foo();\n    }\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nWhileStatement"];\n    s1_4[label="Identifier (b)"];\n    s1_5[label="BlockStatement\\nIfStatement\\nIdentifier (c)"];\n    s1_6[label="BlockStatement\\nContinueStatement"];\n    s1_10[label="WhileStatement:exit\\nProgram:exit"];\n    s1_9[label="WhileStatement:exit\\nBlockStatement:exit"];\n    s1_8[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_7[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_6->s1_4;\n    s1_2->s1_10;\n    s1_4->s1_9->s1_2;\n    s1_5->s1_8->s1_4;\n    s1_6->s1_7->s1_8;\n    s1_10->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@153>-', 'block bR@169>-', 'block cR@186>- fooR@231>-', 'block'])
  })

  it("ESLint's code-path fixture while--continue-simple.js scopes as eslint-scope does", { meta: { steps: 712 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_7;\ns1_3->s1_6->s1_2;\ns1_4->s1_5->s1_6;\ns1_7->final;\n*/\nwhile (a) {\n    if (b) {\n        continue;\n    }\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nIfStatement\\nIdentifier (b)"];\n    s1_4[label="BlockStatement\\nContinueStatement"];\n    s1_7[label="WhileStatement:exit\\nProgram:exit"];\n    s1_6[label="ExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_5[style="rounded,dashed,filled",fillcolor="#FF9800",label="<<unreachable>>\\nBlockStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_2->s1_7;\n    s1_3->s1_6->s1_2;\n    s1_4->s1_5->s1_6;\n    s1_7->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@115>-', 'block bR@128>- fooR@161>-', 'block'])
  })

  it("ESLint's code-path fixture while--direct-nest.js scopes as eslint-scope does", { meta: { steps: 444 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_4;\ns1_2->s1_7;\ns1_4->s1_6->s1_2;\ns1_7->final;\n*/\nwhile (a)\n    while (b)\n        foo\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)\\nIdentifier:exit (a)"];\n    s1_3[label="WhileStatement"];\n    s1_4[label="Identifier (b)\\nIdentifier:exit (b)"];\n    s1_5[label="ExpressionStatement\\nIdentifier (foo)\\nIdentifier:exit (foo)\\nExpressionStatement:exit"];\n    s1_7[label="WhileStatement:exit\\nProgram:exit"];\n    s1_6[label="WhileStatement:exit"];\n    initial->s1_1->s1_2->s1_3->s1_4->s1_5->s1_4;\n    s1_2->s1_7;\n    s1_4->s1_6->s1_2;\n    s1_7->final;\n} \n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@109>- bR@123>- fooR@134>-'])
  })

  it("ESLint's code-path fixture while--empty.js scopes as eslint-scope does", { meta: { steps: 232 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_4->final;\n*/\nwhile (a) {\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement"];\n    s1_4[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@67>-', 'block'])
  })

  it("ESLint's code-path fixture while--simple.js scopes as eslint-scope does", { meta: { steps: 439 } }, () => {
    expect(
      scopesOf(
        '/*expected\ninitial->s1_1->s1_2->s1_3->s1_2->s1_4->final;\n*/\nwhile (a) {\n    foo();\n}\n\n/*DOT\ndigraph {\n    node[shape=box,style="rounded,filled",fillcolor=white];\n    initial[label="",shape=circle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    final[label="",shape=doublecircle,style=filled,fillcolor=black,width=0.25,height=0.25];\n    s1_1[label="Program\\nWhileStatement"];\n    s1_2[label="Identifier (a)"];\n    s1_3[label="BlockStatement\\nExpressionStatement\\nCallExpression\\nIdentifier (foo)"];\n    s1_4[label="WhileStatement:exit\\nProgram:exit"];\n    initial->s1_1->s1_2->s1_3->s1_2->s1_4->final;\n}\n*/\n',
        'js',
      ),
    ).toEqual(['global', 'module aR@67>-', 'block fooR@76>-'])
  })
})

describe('references', () => {
  it('a pattern declares the names in it and nothing for the pattern itself', { meta: { steps: 219 } }, () => {
    expect(walkedOf('let [a] = 0', 'ts').map(({ set }) => Array.from(set.keys()))).toEqual([[], ['a']])
  })

  it('scopes an array pattern assignment from an array as eslint-scope does', { meta: { steps: 606 } }, () => {
    expect(scopesOf('let a, b; [a, b] = [b, a]', 'ts')).toEqual(['global', 'module aW@11>Variable@4 bW@14>Variable@7 bR@20>Variable@7 aR@23>Variable@4'])
  })

  it('scopes a nested assignment inside a pattern as eslint-scope does', { meta: { steps: 581 } }, () => {
    expect(scopesOf('let a, b; [a = (b = 1)] = []', 'ts')).toEqual(['global', 'module aW@11>Variable@4 aW@11>Variable@4 bW@16>Variable@7'])
  })

  it('scopes a rest element in an assignment as eslint-scope does', { meta: { steps: 465 } }, () => {
    expect(scopesOf('let a; [...a] = [1]', 'ts')).toEqual(['global', 'module aW@11>Variable@4'])
  })

  it('scopes a spread in an array as eslint-scope does', { meta: { steps: 438 } }, () => {
    expect(scopesOf('let a; const x = [...a]', 'ts')).toEqual(['global', 'module xW@13>Variable@13 aR@21>Variable@4'])
  })

  it('scopes a member target in a pattern as eslint-scope does', { meta: { steps: 551 } }, () => {
    expect(scopesOf('const o = {}; [o.p] = [1]', 'ts')).toEqual(['global', 'module oW@6>Variable@6 oR@15>Variable@6'])
  })

  it('scopes a computed member target in a pattern as eslint-scope does', { meta: { steps: 682 } }, () => {
    expect(scopesOf('const o = {}, k = 1; [o[k]] = [1]', 'ts')).toEqual(['global', 'module oW@6>Variable@6 kW@14>Variable@14 kR@24>Variable@14 oR@22>Variable@6'])
  })

  it('scopes a call result as a member target as eslint-scope does', { meta: { steps: 665 } }, () => {
    expect(scopesOf('const g = () => ({}); [g().p] = [1]', 'ts')).toEqual(['global', 'module gW@6>Variable@6 gR@23>Variable@6', 'function'])
  })

  it('scopes an object pattern with a computed key as eslint-scope does', { meta: { steps: 468 } }, () => {
    expect(scopesOf('const k = 1; const { [k]: v } = {}', 'ts')).toEqual(['global', 'module kW@6>Variable@6 vW@26>Variable@26 kR@22>Variable@6'])
  })

  it('scopes an object pattern with a default as eslint-scope does', { meta: { steps: 531 } }, () => {
    expect(scopesOf('const d = 1; const { v = d } = {}', 'ts')).toEqual(['global', 'module dW@6>Variable@6 vW@21>Variable@21 vW@21>Variable@21 dR@25>Variable@6'])
  })

  it('scopes a private name check as eslint-scope does', { meta: { steps: 798 } }, () => {
    expect(scopesOf('class C { #x = 1; m(o) { return #x in o } }', 'ts')).toEqual(['global', 'module', 'class', 'class-field-initializer', 'function oR@38>Parameter@20'])
  })

  it('scopes this inside a method as eslint-scope does', { meta: { steps: 484 } }, () => {
    expect(scopesOf('class C { m() { return this } }', 'ts')).toEqual(['global', 'module', 'class', 'function'])
  })

  it('scopes an export of every name as eslint-scope does', { meta: { steps: 134 } }, () => {
    expect(scopesOf("export * from './a.ts'", 'ts')).toEqual(['global', 'module'])
  })

  it('scopes an exported declaration as eslint-scope does', { meta: { steps: 357 } }, () => {
    expect(scopesOf('export const a = 1, b = a', 'ts')).toEqual(['global', 'module aW@13>Variable@13 bW@20>Variable@20 aR@24>Variable@13'])
  })

  it('scopes an exported default expression as eslint-scope does', { meta: { steps: 323 } }, () => {
    expect(scopesOf('const a = 1; export default a', 'ts')).toEqual(['global', 'module aW@6>Variable@6 aR@28>Variable@6'])
  })

  it('scopes an exported default function as eslint-scope does', { meta: { steps: 373 } }, () => {
    expect(scopesOf('export default function g() { return g }', 'ts')).toEqual(['global', 'module', 'function gR@37>FunctionName@24'])
  })

  it('scopes a switch with a lexical declaration as eslint-scope does', { meta: { steps: 692 } }, () => {
    expect(scopesOf('const x = 1; switch (x) { case 1: let y = x; break }', 'ts')).toEqual(['global', 'module xW@6>Variable@6 xR@21>Variable@6', 'switch yW@38>Variable@38 xR@42>Variable@6'])
  })

  it('scopes arguments inside a function as eslint-scope does', { meta: { steps: 307 } }, () => {
    expect(scopesOf('function g() { return arguments }', 'ts')).toEqual(['global', 'module', 'function argumentsR@22>-'])
  })

  it('scopes arguments inside an arrow inside a function as eslint-scope does', { meta: { steps: 365 } }, () => {
    expect(scopesOf('function g() { return () => arguments }', 'ts')).toEqual(['global', 'module', 'function', 'function argumentsR@28>-'])
  })

  it('scopes a class declaration naming itself as eslint-scope does', { meta: { steps: 496 } }, () => {
    expect(scopesOf('class C { m() { return C } }', 'ts')).toEqual(['global', 'module', 'class', 'function CR@23>ClassName@6'])
  })

  it('scopes a class expression naming itself as eslint-scope does', { meta: { steps: 597 } }, () => {
    expect(scopesOf('const D = class C { m() { return C } }', 'ts')).toEqual(['global', 'module DW@6>Variable@6', 'class', 'function CR@33>ClassName@16'])
  })

  it('scopes a parameter default reading a later parameter as eslint-scope does', { meta: { steps: 464 } }, () => {
    expect(scopesOf('function g(a = b, b) { return a }', 'ts')).toEqual(['global', 'module', 'function aW@11>Parameter@11 bR@15>Parameter@18 aR@30>Parameter@11'])
  })

  describe(
    'resolvesIn',
    {
      meta: {
        justifies: [
          {
            id: 'tell|src/graph/cfg/scopes/scopes.ts|resolvesIn|0|definition.name.start > bodyStart',
            basis: '134719ccea7510e495bba16b98bb5737ec278cd9a64b6974db13dd96dedab1d0',
            reason: 'a block body starts with a brace and an expression body declares nothing, so no definition starts exactly where a body does, while the comparison itself tells body names from parameters',
          },
        ],
      },
    },
    () => {
      it('scopes a parameter default reading an outer name as eslint-scope does', { meta: { steps: 594 } }, () => {
        expect(scopesOf('const b = 1; function g(a = b) { return a }', 'ts')).toEqual(['global', 'module bW@6>Variable@6', 'function aW@24>Parameter@24 bR@28>Variable@6 aR@40>Parameter@24'])
      })
    },
  )

  it('scopes a for loop with a let as eslint-scope does', { meta: { steps: 685 } }, () => {
    expect(scopesOf('for (let i = 0; i < 2; i++) i', 'ts')).toEqual(['global', 'module', 'for iW@9>Variable@9 iR@16>Variable@9 iRW@23>Variable@9 iR@28>Variable@9'])
  })

  it('scopes a for...of with a const as eslint-scope does', { meta: { steps: 573 } }, () => {
    expect(scopesOf('const xs = []; for (const x of xs) x', 'ts')).toEqual(['global', 'module xsW@6>Variable@6', 'for xW@26>Variable@26 xsR@31>Variable@6 xR@35>Variable@26'])
  })

  it('scopes a for...in with a var as eslint-scope does', { meta: { steps: 560 } }, () => {
    expect(scopesOf('const o = {}; for (var k in o) k', 'ts')).toEqual(['global', 'module oW@6>Variable@6 kW@23>Variable@23 oR@28>Variable@6 kR@31>Variable@23'])
  })

  it('scopes a catch with a destructured parameter as eslint-scope does', { meta: { steps: 504 } }, () => {
    expect(scopesOf('try {} catch ({ message }) { message }', 'ts')).toEqual(['global', 'module', 'block', 'catch', 'block messageR@29>CatchClause@16'])
  })

  it('scopes a labeled statement as eslint-scope does', { meta: { steps: 273 } }, () => {
    expect(scopesOf('a: for (;;) break a', 'ts')).toEqual(['global', 'module'])
  })

  it('scopes a property key that is no reference as eslint-scope does', { meta: { steps: 524 } }, () => {
    expect(scopesOf('const o = { a: 1 }; o.a', 'ts')).toEqual(['global', 'module oW@6>Variable@6 oR@20>Variable@6'])
  })

  it('scopes a method with a computed key as eslint-scope does', { meta: { steps: 697 } }, () => {
    expect(scopesOf('const k = 1; const o = { [k]() { return k } }', 'ts')).toEqual(['global', 'module kW@6>Variable@6 oW@19>Variable@19 kR@26>Variable@6', 'function kR@40>Variable@6'])
  })

  it('scopes a class field reading an outer name as eslint-scope does', { meta: { steps: 498 } }, () => {
    expect(scopesOf('const a = 1; class C { b = a }', 'ts')).toEqual(['global', 'module aW@6>Variable@6', 'class', 'class-field-initializer aR@27>Variable@6'])
  })

  it('scopes a static block as eslint-scope does', { meta: { steps: 543 } }, () => {
    expect(scopesOf('const a = 1; class C { static { a } }', 'ts')).toEqual(['global', 'module aW@6>Variable@6', 'class', 'class-static-block aR@32>Variable@6'])
  })

  it('scopes a function expression naming itself as eslint-scope does', { meta: { steps: 418 } }, () => {
    expect(scopesOf('const g = function h() { return h }', 'ts')).toEqual(['global', 'module gW@6>Variable@6', 'function-expression-name', 'function hR@32>FunctionName@19'])
  })

  it('scopes a compound assignment as eslint-scope does', { meta: { steps: 388 } }, () => {
    expect(scopesOf('let a = 1; a += 2', 'ts')).toEqual(['global', 'module aW@4>Variable@4 aRW@11>Variable@4'])
  })

  it('scopes an update expression as eslint-scope does', { meta: { steps: 349 } }, () => {
    expect(scopesOf('let a = 1; a++', 'ts')).toEqual(['global', 'module aW@4>Variable@4 aRW@11>Variable@4'])
  })

  it('scopes a logical assignment as eslint-scope does', { meta: { steps: 388 } }, () => {
    expect(scopesOf('let a = 1; a ??= 2', 'ts')).toEqual(['global', 'module aW@4>Variable@4 aRW@11>Variable@4'])
  })

  it('scopes a variable shadowed in a block as eslint-scope does', { meta: { steps: 552 } }, () => {
    expect(scopesOf('const a = 1; { const a = 2; a }', 'ts')).toEqual(['global', 'module aW@6>Variable@6', 'block aW@21>Variable@21 aR@28>Variable@21'])
  })

  it('scopes a var read before its declaration as eslint-scope does', { meta: { steps: 469 } }, () => {
    expect(scopesOf('function g() { a; var a = 1 }', 'ts')).toEqual(['global', 'module', 'function aR@15>Variable@22 aW@22>Variable@22'])
  })

  it('scopes an import read as eslint-scope does', { meta: { steps: 343 } }, () => {
    expect(scopesOf("import { a } from './a.ts'; a", 'ts')).toEqual(['global', 'module aR@28>ImportBinding@9'])
  })

  it('scopes a default import read as eslint-scope does', { meta: { steps: 327 } }, () => {
    expect(scopesOf("import a from './a.ts'; a", 'ts')).toEqual(['global', 'module aR@24>ImportBinding@7'])
  })

  it('scopes a namespace import read as eslint-scope does', { meta: { steps: 395 } }, () => {
    expect(scopesOf("import * as a from './a.ts'; a.b", 'ts')).toEqual(['global', 'module aR@29>ImportBinding@12'])
  })

  it('scopes a typed name as eslint-scope does', { meta: { steps: 366 } }, () => {
    expect(scopesOf('const a: number = 1; a', 'ts')).toEqual(['global', 'module aW@6>Variable@6 aR@21>Variable@6'])
  })

  it('scopes an enum read as eslint-scope does', { meta: { steps: 574 } }, () => {
    expect(scopesOf('enum E { A } E.A', 'ts')).toEqual(['global', 'module ER@5>- AR@9>- ER@13>-'])
  })

  it('scopes a name inside a type annotation, which reads no variable as eslint-scope does', { meta: { steps: 565 } }, () => {
    expect(scopesOf('let b = 1; function g(a: typeof b) { return a }', 'ts')).toEqual(['global', 'module bW@4>Variable@4', 'function aR@44>Parameter@22'])
  })

  it('scopes a private name in a class as eslint-scope does', { meta: { steps: 694 } }, () => {
    expect(scopesOf('class C { #x = 1; m() { return this.#x } }', 'ts')).toEqual(['global', 'module', 'class', 'class-field-initializer', 'function'])
  })

  it('scopes an export of every name under one as eslint-scope does', { meta: { steps: 178 } }, () => {
    expect(scopesOf("export * as ns from './a.ts'", 'ts')).toEqual(['global', 'module'])
  })
})

describe('eslint-scope parity', () => {
  it('a class expression binds its name only inside itself', { meta: { steps: 415 } }, () => {
    expect(scopesOf('const C = class D {}; D', 'ts')).toEqual(['global', 'module CW@6>Variable@6 DR@22>-', 'class'])
  })

  it('a class declaration binds its name outside itself', { meta: { steps: 308 } }, () => {
    expect(scopesOf('class A {} A', 'ts')).toEqual(['global', 'module AR@11>ClassName@6', 'class'])
  })

  it('an anonymous class binds no name', { meta: { steps: 202 } }, () => {
    expect(scopesOf('export default class {}', 'ts')).toEqual(['global', 'module', 'class'])
  })

  it('an export specifier declares nothing', { meta: { steps: 545 } }, () => {
    expect(scopesOf('export { foo }; var foo = 1; foo', 'ts')).toEqual(['global', 'module fooR@9>Variable@20 fooW@20>Variable@20 fooR@29>Variable@20'])
  })

  it('a with statement opens a scope for its body', { meta: { steps: 478 } }, () => {
    expect(scopesOf('with (o) { a = b }', 'js')).toEqual(['global', 'module oR@6>-', 'with', 'block aW@11>- bR@15>-'])
  })

  it("a parameter property's decorator reads its call's arguments before its callee's object", { meta: { steps: 1201 } }, () => {
    expect(scopesOf('class C { constructor(@I(f(a), g) public s = q, @J.k(m) private y) {} }', 'ts')).toEqual(['global', 'module', 'class', 'function sW@41>Parameter@41 fR@25>- aR@27>- gR@31>- qR@45>- mR@53>- JR@49>-'])
  })

  it('a decorator on a plain parameter reads nothing', { meta: { steps: 512 } }, () => {
    expect(scopesOf('class C { m(@d a = 1) {} }', 'ts')).toEqual(['global', 'module', 'class', 'function aW@15>Parameter@15'])
  })

  it('a member as a for-of target reads its object before the right side', { meta: { steps: 341 } }, () => {
    expect(scopesOf('for (o.p of arr) ;', 'ts')).toEqual(['global', 'module oR@5>- arrR@12>-'])
  })

  it('a type annotation on an array or rest pattern binds nothing', { meta: { steps: 574 } }, () => {
    expect(scopesOf('const [a]: T = x; function f(...r: U[]) {}', 'ts')).toEqual(['global', 'module aW@7>Variable@7 xR@15>-', 'function'])
  })

  it('a type annotation on an object pattern binds its names', { meta: { steps: 550 } }, () => {
    expect(scopesOf('const { a }: { b: T } = x', 'ts')).toEqual(['global', 'module aW@8>Variable@8 bW@15>Variable@15 TW@18>Variable@18 xR@24>-'])
  })

  it("a plain function's own arguments hides an outer variable of that name", { meta: { steps: 471 } }, () => {
    expect(scopesOf('var arguments = 1; function f() { return arguments }', 'ts')).toEqual(['global', 'module argumentsW@4>Variable@4', 'function argumentsR@41>-'])
  })

  it("a JSX element's attribute reads stay its own, apart from an export specifier's", { meta: { steps: 567 } }, () => {
    expect(scopesOf('const e = <A x={y} />', 'tsx')).toEqual(['global', 'module eW@6>Variable@6 yR@16>-'])
  })

  it('a reference after a named function expression is read in the scope around it, once both of its scopes close', { meta: { steps: 419 } }, () => {
    expect(scopesOf('const f = function g() {}; x', 'ts')).toEqual(['global', 'module fW@6>Variable@6 xR@27>-', 'function-expression-name', 'function'])
  })

  it("a class decorator's assignment writes nothing, as eslint-scope skips the decorator whole", { meta: { steps: 406 } }, () => {
    expect(scopesOf('let x; @d(x = 1) class A {}', 'ts')).toEqual(['global', 'module', 'class'])
  })

  it('a default function without a name declares none', { meta: { steps: 198 } }, () => {
    expect(scopesOf('export default function () {}', 'js')).toEqual(['global', 'module', 'function'])
  })

  it('a name a switch declares resolves inside it, since a switch scope has no defaults before a body', { meta: { steps: 593 } }, () => {
    expect(scopesOf('switch (x) { case 1: let a = 1; a }', 'ts')).toEqual(['global', 'module xR@8>-', 'switch aW@25>Variable@25 aR@32>Variable@25'])
  })

  it("a block's own arguments reads the variable of that name around it, since only a function declares its own", { meta: { steps: 396, answers: "crush|src/graph/cfg/scopes/scopes.ts|resolvedOf|0|scope.type === 'function'" } }, () => {
    expect(scopesOf('var arguments = 1; { arguments }', 'ts')).toEqual(['global', 'module argumentsW@4>Variable@4', 'block argumentsR@21>Variable@4'])
  })

  it(
    "an arrow's arguments reads the variable of that name around it, since an arrow declares none of its own",
    { meta: { steps: 419, answers: "crush|src/graph/cfg/scopes/scopes.ts|resolvedOf|0|scope.block.type !== 'ArrowFunctionExpression'" } },
    () => {
      expect(scopesOf('var arguments = 1; const f = () => arguments', 'ts')).toEqual(['global', 'module argumentsW@4>Variable@4 fW@25>Variable@25', 'function argumentsR@35>Variable@4'])
    },
  )

  it("a parameter property decorator's type arguments leave what its callee reads", { meta: { steps: 769, answers: "crush|src/graph/cfg/scopes/scopes.ts|scopeWalker.patternChildMode|1|key !== 'callee'" } }, () => {
    expect(scopesOf('class C { constructor(@a.b<T>(c) private x: number) {} }', 'ts')).toEqual(['global', 'module', 'class', 'function cR@30>- aR@23>-'])
  })

  it("a JSX element's type arguments read nothing", { meta: { steps: 381 } }, () => {
    expect(scopesOf('const e = <A<T> />', 'tsx')).toEqual(['global', 'module eW@6>Variable@6'])
  })

  it('a key spelled super is no reference', { meta: { steps: 747 } }, () => {
    expect(scopesOf('interface I { super: number; s: number }', 'ts')).toEqual(['global', 'module IR@10>- sR@29>-'])
  })

  it('a pattern itself declares no variable', { meta: { steps: 430 } }, () => {
    expect(scopesOf('function f({ a }) { return undefined }', 'ts')).toEqual(['global', 'module', 'function undefinedR@27>-'])
  })

  it('a default resolves to a parameter the body redeclares with var', { meta: { steps: 447 } }, () => {
    expect(scopesOf('function f(x, b = x) { var x }', 'ts')).toEqual(['global', 'module', 'function bW@14>Parameter@14 xR@18>Parameter@11'])
  })

  it("a declared function's parameter types read nothing", { meta: { steps: 441 } }, () => {
    expect(scopesOf('declare function f(a: T): void', 'ts')).toEqual(['global', 'module fR@17>- aR@19>-'])
  })

  it("a computed field key is read in the class scope, not the field's initializer", { meta: { steps: 355 } }, () => {
    expect(scopesOf('class C { [k] = 1 }', 'ts')).toEqual(['global', 'module', 'class kR@11>-', 'class-field-initializer'])
  })

  it('a computed method key is read but its decorator is not', { meta: { steps: 439 } }, () => {
    expect(scopesOf('class C { @d [k]() {} }', 'ts')).toEqual(['global', 'module', 'class kR@14>-', 'function'])
  })
})

const walkOf = (source: string): ReturnType<typeof scopeWalker> => {
  const { program } = parsedOf(source, `fresh-${parses++}.ts`)
  const walker = scopeWalker(program)
  const visit = (node: Node, parent: Node, key: string): void => {
    walker.enter(node, parent, key, true)
    for (const childKey of visitorKeys[node.type] ?? []) {
      const value: unknown = Reflect.get(node, childKey)
      for (const child of Array.isArray(value) ? value : [value]) {
        if (isNode(child)) visit(child, node, childKey)
      }
    }

    walker.exit(node, parent, key)
  }

  visit(program, program, program.type)
  return walker
}

describe('writes', () => {
  it('each write stores the value eslint-scope names for it: a default, an init, a loop right side, an assignment', { meta: { steps: 1186 } }, () => {
    const source = 'let x; const { a = 1 } = o; for (x of b) ; for (const c of d) ; x = y'
    const writes = walkOf(source).scopes.flatMap((scope) => {
      return scope.references
        .filter((reference) => reference.isWrite)
        .map((reference) => `${'name' in reference.identifier ? reference.identifier.name : ''} ${reference.writeExpr ? source.slice(reference.writeExpr.start, reference.writeExpr.end) : '-'}`)
    })
    expect(writes).toEqual(['a 1', 'a o', 'x b', 'x y', 'c d'])
  })
})
