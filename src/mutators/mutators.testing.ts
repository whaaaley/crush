import { assert } from 'vite-plus/test'
import { bindingsOf } from '../graph/cfg/cfg.ts'
import { pathsOf } from '../graph/cfg/paths.ts'
import { walk } from '../utils/ast.ts'
import { parsedOf } from '../utils/ast.testing.ts'
import { dataOf } from '../utils/safe.testing.ts'
import { mutationsOf } from './mutator.ts'
import { mutators } from './mutators.ts'

let parses = 0

export const mutantsOf = (name: string, source: string): string[] => {
  const mutator = mutators.find((each) => each.name === name)
  assert(mutator, `no mutator ${name}`)
  const found: string[] = []
  const parsed = parsedOf(source, `fresh-${parses++}.ts`)
  const bindings = bindingsOf(dataOf(pathsOf(parsed)))
  walk(parsed.program, (visit) => {
    for (const { start, end, replacement } of mutationsOf(mutator, { ...visit, source, comments: parsed.comments, path: 'a.ts', project: new Map(), bindings })) found.push(source.slice(0, start) + replacement + source.slice(end))
  })
  return found
}

export const spansOf = (name: string, source: string): number[][] => {
  const mutator = mutators.find((each) => each.name === name)
  assert(mutator, `no mutator ${name}`)
  const found: number[][] = []
  const parsed = parsedOf(source, `fresh-${parses++}.ts`)
  const bindings = bindingsOf(dataOf(pathsOf(parsed)))
  walk(parsed.program, (visit) => {
    for (const { start, end } of mutationsOf(mutator, { ...visit, source, comments: parsed.comments, path: 'a.ts', project: new Map(), bindings })) found.push([start, end])
  })
  return found
}

export const kindsOf = (name: string, source: string): string[] => {
  const mutator = mutators.find((each) => each.name === name)
  assert(mutator, `no mutator ${name}`)
  const found: string[] = []
  const parsed = parsedOf(source, `fresh-${parses++}.ts`)
  const bindings = bindingsOf(dataOf(pathsOf(parsed)))
  walk(parsed.program, (visit) => {
    for (const { kind } of mutationsOf(mutator, { ...visit, source, comments: parsed.comments, path: 'a.ts', project: new Map(), bindings })) found.push(kind)
  })
  return found
}
