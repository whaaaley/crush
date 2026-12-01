import { type AST, Linter, type Rule } from 'eslint'
import { analyze } from 'eslint-scope'
import { type Node, type Program, visitorKeys } from 'oxc-parser'
import { z } from 'zod'
import type { codePathWalker } from '../graph/cfg/code-paths/analyzer.ts'
import type { resolvedOf, scopeWalker } from '../graph/cfg/scopes/scopes.ts'
import { type CrushError, failed } from '../utils/errors.ts'
import { valueAt } from '../utils/lookup.ts'
import type { Safe } from '../utils/safe.ts'
import type { View } from './parity.operations.ts'

export type Ports = { codePathWalker: typeof codePathWalker; scopeWalker: typeof scopeWalker; resolvedOf: typeof resolvedOf }

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'

type Visit = { node: Node; parent: Node; key: string; isLeaving: boolean }

type Visitor = (node: Node, parent: Node, key: string) => void

// Enters and leaves every node by oxc's child keys in order, the root as its own parent, on a stack of its own so a deeply nested file never overflows the call stack.
const walkTree = (program: Program, enter: Visitor, exit: Visitor): void => {
  const stack: Visit[] = [{ node: program, parent: program, key: program.type, isLeaving: false }]
  for (let visit = stack.pop(); visit; visit = stack.pop()) {
    const { node, parent, key } = visit
    if (visit.isLeaving) {
      exit(node, parent, key)
      continue
    }

    enter(node, parent, key)
    stack.push({ ...visit, isLeaving: true })
    const children = valueAt(visitorKeys, node.type).flatMap((childKey) => {
      const held: unknown = Reflect.get(node, childKey)
      return [held]
        .flat()
        .filter(isNode)
        .map((child) => ({ node: child, parent: node, key: childKey, isLeaving: false }))
    })
    for (const child of children.toReversed()) stack.push(child)
  }
}

const segmentOf = (id: string, reachable: boolean, next: string[]): string => `${id}${reachable ? '' : '!'}>${next.join(',')}`

export const portCodePathsOf = (ports: Ports, program: Program): View => {
  const walker = ports.codePathWalker(program)
  walkTree(
    program,
    (node, parent) => walker.enter(node, parent),
    (node, parent) => walker.exit(node, parent),
  )
  return walker.graphs.map((graph) => graph.segments.map(({ id, reachable, next }) => segmentOf(id, reachable, next)).toSorted())
}

const referenceOf = ({ name, read, write, start, definition }: { name: string; read: boolean; write: boolean; start: number; definition: string }): string => `${name}${read ? 'R' : ''}${write ? 'W' : ''}@${start}>${definition}`

export const portScopesOf = (ports: Ports, program: Program): View => {
  const walker = ports.scopeWalker(program)
  walkTree(program, (node, parent, key) => walker.enter(node, parent, key, true), walker.exit)
  const rowOf = (reference: (typeof walker.scopes)[number]['references'][number]): string => {
    const variable = ports.resolvedOf(reference)
    const [found] = variable ? variable.defs : []
    const definition = found ? `${found.type}@${found.name.start}` : '-'
    return referenceOf({ name: 'name' in reference.identifier ? String(reference.identifier.name) : '', read: reference.isRead, write: reference.isWrite, start: reference.identifier.start, definition })
  }

  return walker.scopes.map((scope) => Array.of<string>(scope.type).concat(scope.references.map(rowOf)))
}

// The oracles locate nodes by range and ESLint by line and column too, which oxc leaves off, so each node gets them, every column on one line.
const ranged = (program: Program): void => {
  const stack: unknown[] = [program]
  while (stack.length) {
    const value = stack.pop()
    if (Array.isArray(value)) {
      // oxlint-disable-next-line typescript/no-unsafe-argument -- the walk reads slots by visitor keys chosen at run time, so no static type names what they hold
      stack.push(...value)
      continue
    }

    if (!isNode(value)) continue
    Reflect.set(value, 'range', [value.start, value.end])
    Reflect.set(value, 'loc', { start: { line: 1, column: value.start }, end: { line: 1, column: value.end } })
    for (const key of Object.keys(value)) {
      const child: unknown = Reflect.get(value, key)
      if (key !== 'range' && key !== 'loc' && key !== 'parent' && typeof child === 'object') stack.push(child)
    }
  }
}

type EslintProgram = Parameters<typeof analyze>[0]

// Oxc's tree is ESTree with ranges once `ranged` has run, which is all the oracles read.
const rangedProgram = z.custom<EslintProgram & AST.Program>((value) => isNode(value) && value.type === 'Program' && 'range' in value && Array.isArray(value.range))

const startOf = (node: { range?: [number, number] }): number => {
  if (!node.range) throw new Error('node without a range')
  return node.range[0]
}

export const eslintScopesOf = (program: Program): View => {
  ranged(program)
  const options = { ignoreEval: true, ecmaVersion: 2026, sourceType: 'module', childVisitorKeys: visitorKeys, fallback: 'iteration' } as const
  const { scopes } = analyze(rangedProgram.parse(program), options)
  const rowOf = (reference: (typeof scopes)[number]['references'][number]): string => {
    const [found] = reference.resolved ? reference.resolved.defs : []
    const definition = found ? `${found.type}@${startOf(found.name)}` : '-'
    return referenceOf({ name: reference.identifier.name, read: reference.isRead(), write: reference.isWrite(), start: startOf(reference.identifier), definition })
  }

  return scopes.map((scope) => Array.of<string>(scope.type).concat(scope.references.map(rowOf)))
}

const linter = new Linter({ configType: 'flat' })

const segmentsFrom = (codePath: Rule.CodePath): string[] => {
  const seen = new Map<string, Rule.CodePathSegment>()
  const stack = [codePath.initialSegment]
  for (let segment = stack.pop(); segment; segment = stack.pop()) {
    if (seen.has(segment.id)) continue
    seen.set(segment.id, segment)
    stack.push(...segment.allNextSegments)
  }

  return [...seen.values()]
    .map((segment) => {
      return segmentOf(
        segment.id,
        segment.reachable,
        segment.allNextSegments.map(({ id }) => id),
      )
    })
    .toSorted()
}

type CodePathsInput = { program: Program; source: string; path: string }

export const eslintCodePathsOf = ({ program, source, path }: CodePathsInput): Safe<View, CrushError> => {
  ranged(program)
  const ast = { ...rangedProgram.parse(program), tokens: [], comments: [] }
  const views: View = []
  const rule: Rule.RuleModule = { create: () => ({ onCodePathEnd: (codePath: Rule.CodePath) => views.push(segmentsFrom(codePath)) }) }
  const parser = { parseForESLint: (): { ast: typeof ast; visitorKeys: typeof visitorKeys } => ({ ast, visitorKeys }) }
  const config: Linter.Config = {
    files: ['**/*.ts', '**/*.js', '**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', parser },
    plugins: { parity: { rules: { paths: rule } } },
    rules: { 'parity/paths': 'error' },
  }
  const fatal = linter.verify(source, config, { filename: `file${path.slice(path.lastIndexOf('.'))}` }).find((message) => message.fatal)
  if (fatal) return failed(fatal.message)
  return { data: views, error: null }
}
