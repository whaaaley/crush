import type { Node, NodeOf } from '../../utils/ast.ts'
import { testLabelOf } from '../../judge/judge.operations.ts'
import { fixedTextOf, type FileTree } from '../symbols/file.ts'
import { functionKey } from '../symbols/keys.ts'

// What a test file runs: each test by its key as Vitest names it, empty for one crush cannot name, and each hook and describe body by its group path and hook.
// Each names the function it runs, and each group's body sits beside the body of every test or hook inside it.
export type Runners = { tests: [string, string][]; hooks: [string, string][]; inside: [string, string][] }

const functionTypes: ReadonlySet<string> = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

// The calls Vitest declares a test and a group of tests with.
const testCallees: ReadonlySet<string> = new Set(['it', 'test'])
const groupCallees: ReadonlySet<string> = new Set(['describe', 'suite'])
const hookCallees: ReadonlySet<string> = new Set(['beforeAll', 'beforeEach', 'afterAll', 'afterEach', 'aroundAll', 'aroundEach'])

// The tests, hooks and describe bodies a test file declares, by the graph's keys for the functions they run.
export const runnersOf = (path: string, tree: FileTree | null): Runners => {
  const runners: Runners = { tests: [], hooks: [], inside: [] }
  if (!tree) return runners
  const { parents, owners, bindings, definitionOf } = tree

  // A test is an `it` or `test` call, through modifiers such as `skip` or `concurrent`, named by its fixed title and the titles of the `describe` calls around it.
  // A title Vitest formats per row, as an `each` table's, or one computed at run time, cannot be named, so its test is kept by its file alone.
  const callOf = (node: Node, callees: ReadonlySet<string>): { call: NodeOf<'CallExpression'>; title: string | null } | null => {
    if (node.type !== 'CallExpression') return null
    let isFormatted = false
    let callee: Node = node.callee
    for (;;) {
      if (callee.type === 'CallExpression') {
        isFormatted = true
        callee = callee.callee
      } else if (callee.type === 'MemberExpression' && !callee.computed) callee = callee.object
      else break
    }
    if (callee.type !== 'Identifier' || !callees.has(callee.name)) return null
    return { call: node, title: isFormatted ? null : fixedTextOf(node.arguments[0]) }
  }
  // A test's body is a function written in place, or one a name binds, read through its binding.
  // The body is the first function argument after the title, a timeout or options after it aside.
  const bodyOf = (call: NodeOf<'CallExpression'>, hasTitle: boolean): string | undefined => {
    const body = call.arguments.slice(hasTitle ? 1 : 0).find((argument) => functionTypes.has(argument.type) || argument.type === 'Identifier')
    if (!body) return undefined
    return functionTypes.has(body.type) ? functionKey(path, body.start) : bindings.get(definitionOf.get(body) ?? body)
  }
  const seen = new Map<string, number>()
  // Each runner's call and body, so a group knows the tests and hooks inside it.
  const runnerCalls = new Map<Node, string>()
  for (const node of owners.keys()) {
    const test = callOf(node, testCallees)
    if (!test) continue
    const body = bodyOf(test.call, true)
    if (!body) continue
    runnerCalls.set(node, body)
    const groups: (string | null)[] = []
    for (let above = parents.get(node); above; above = parents.get(above)) {
      const group = callOf(above, groupCallees)
      if (group) groups.unshift(group.title)
    }
    const label = test.title !== null && groups.every((title) => title !== null) ? testLabelOf({ file: path, groups, title: test.title }, seen) : ''
    runners.tests.push([label, body])
  }

  // A hook and a describe body run code for the tests around them, so each is listed beside the tests, named by its group path and its hook.
  for (const node of owners.keys()) {
    if (node.type !== 'CallExpression') continue
    const hook = node.callee.type === 'Identifier' && hookCallees.has(node.callee.name) ? node.callee.name : null
    const group = callOf(node, groupCallees)
    if (!hook && !group) continue
    const body = bodyOf(node, group !== null)
    if (!body) continue
    runnerCalls.set(node, body)
    const groups: (string | null)[] = group ? [group.title] : []
    for (let above = parents.get(node); above; above = parents.get(above)) {
      const around = callOf(above, groupCallees)
      if (around) groups.unshift(around.title)
    }
    const titles = hook ? [...groups, hook] : groups
    const isNamed = titles.every((title) => title !== null)
    runners.hooks.push([isNamed ? `${path}::${titles.join(' > ')}` : '', body])
  }

  // A group holds the tests and hooks whose calls sit inside it, at any depth.
  for (const [node, body] of runnerCalls) {
    for (let above = parents.get(node); above; above = parents.get(above)) {
      const group = runnerCalls.get(above)
      if (group && callOf(above, groupCallees)) runners.inside.push([group, body])
    }
  }

  return runners
}
