import type { reachAsks, reachKinds } from '../../crush.tables.ts'
import { type SymbolGraph, reachedFrom } from '../symbols/symbols.ts'
import type { SymbolBindingNode, SymbolNode } from '../symbols/file.ts'
import { fileKey, namespaceKey } from '../symbols/keys.ts'
import type { Runners } from './tests.ts'

// What the graph asks of a node: to remove what nothing reaches, to drop the `export` only its own file needs, to test a pattern exported to be tested, or to remove what only tests reach with its tests.
export type ReachAsk = (typeof reachAsks)[number]

// One question of a node, the imports its removal leaves unread, and the tests it names.
// Code only tests reach names the tests that reach nothing else outside the tests, the tests that also reach live code, and the files holding tests that reach it which crush cannot name.
export type Unused = {
  key: string
  ask: Exclude<ReachAsk, 'none'>
  alongside: string[]
  onlyTests: string[]
  sharedTests: string[]
  unnamedTests: string[]
}

// The questions, and the tests that read each exported pattern, asked about or not, which a removal keeps one of.
export type UnusedOutput = { unused: Unused[]; patternTests: Map<string, string[]> }

export type UnusedInput = { symbols: SymbolGraph; roots: ReadonlyMap<string, 'entry' | 'test'>; runners: ReadonlyMap<string, Runners> }

// Matches a path inside a fixtures folder, whose files a test reads as data rather than runs.
export const fixturePattern = /(^|\/)fixtures\//

// The node every key the graph names stands for; a key it never made is a bug, which reads as a node of no file.
const noNode: SymbolNode = { kind: 'file', key: '', file: '', name: '', line: 0, parsed: false }

// What the entries and tests leave unused, each question holding applied alone.
export const unusedOf = ({ symbols, roots, runners: declared }: UnusedInput): UnusedOutput => {
  const { nodes, edges } = symbols
  const nodeAt = (key: string): SymbolNode => nodes.get(key) ?? noNode
  const startsOf = (root: 'entry' | 'test'): string[] => [...roots].filter(([, kind]) => kind === root).map(([path]) => fileKey(path))
  const fromTests = reachedFrom(edges, startsOf('test'))
  const fromEntries = reachedFrom(edges, startsOf('entry'))
  const reached = new Set([...fromEntries, ...fromTests])
  const bindingAt = (key: string): SymbolBindingNode | null => {
    const node = nodeAt(key)
    return node.kind === 'binding' ? node : null
  }
  const isParsed = (file: string): boolean => {
    const node = nodeAt(fileKey(file))
    return node.kind === 'file' && node.parsed
  }
  const isInTests = (key: string): boolean => roots.get(nodeAt(key).file) === 'test'

  // Who names each node, reached or not, apart from a namespace listing its own file's exports.
  const namedBy = new Map<string, SymbolNode[]>()
  for (const [from, out] of edges) {
    const namer = nodeAt(from)
    if (namer.kind === 'namespace') continue
    for (const to of out) {
      const namers = namedBy.get(to)
      if (namers) namers.push(namer)
      else namedBy.set(to, [namer])
    }
  }
  // An export a star passes on is no namer of its own, so it names its source only while something reads that name through it, by member or through the barrel's whole namespace.
  // The walk keeps its own stack, so a chain of barrels longer than the call stack is walked whole, and past the first star any namer holds the name.
  const isNamedFrom = (key: string, isElsewhere: (from: SymbolNode) => boolean): boolean => {
    const seen = new Set<string>()
    const pending: string[] = []
    for (const from of namedBy.get(key) ?? []) {
      if (!isElsewhere(from)) continue
      if (from.kind !== 'export' || from.isOwn) return true
      pending.push(from.key)
    }
    for (let passed = pending.pop(); passed !== undefined; passed = pending.pop()) {
      if (seen.has(passed)) continue
      seen.add(passed)
      const node = nodeAt(passed)
      for (const from of [...(namedBy.get(passed) ?? []), ...(namedBy.get(namespaceKey(node.file)) ?? [])]) {
        if (from.kind !== 'export' || from.isOwn) return true
        pending.push(from.key)
      }
    }

    return false
  }
  // A question must hold applied alone, so nothing is asked of a node something still names, even unreached code, which is asked about first.
  const askOf = (node: SymbolNode): ReachAsk => {
    // A test's own code is the check, and a fixture is the data it reads, so neither is asked to go, and a file that did not parse is recorded but never asked about.
    if (roots.get(node.file) === 'test' || fixturePattern.test(node.file) || !isParsed(node.file)) return 'none'
    const isOtherFile = (from: SymbolNode): boolean => from.file !== node.file
    // Code only tests reach goes with those tests, so only a namer outside the tests holds it.
    const isOutsideTests = (from: SymbolNode): boolean => isOtherFile(from) && roots.get(from.file) !== 'test'
    const isTestOnly = !fromEntries.has(node.key) && fromTests.has(node.key)
    if (node.kind === 'file' && isTestOnly) return isNamedFrom(node.key, isOutsideTests) ? 'none' : 'tests'
    // An entry is reached from itself, and a test returned above.
    if (node.kind === 'file') return reached.has(node.key) || isNamedFrom(node.key, isOtherFile) ? 'none' : 'remove'
    if (!reached.has(fileKey(node.file))) return 'none'
    // An export leads only to a binding of its own file, so any export naming a binding is that binding's own.
    const isNotExport = (from: SymbolNode): boolean => from.kind !== 'export'
    // Anything naming a binding holds it, its own export, each of several merged declarations' export, or a reader, and none of these is an export a star passes on.
    if (node.kind === 'binding') return !reached.has(node.owner) || namedBy.has(node.key) ? 'none' : 'remove'
    if (node.kind !== 'export' || !node.isOwn) return 'none'
    // A name merged from several declarations is used while any one of them is.
    const { bindings } = node
    const isReached = bindings.some((binding) => reached.has(binding))
    const isNamedOutside = (isElsewhere: (from: SymbolNode) => boolean): boolean => bindings.some((binding) => isNamedFrom(binding, isElsewhere))
    // An export of a file only tests reach is asked with its file, and one whose code the entries run, as a pattern exported to be tested, is no test-only code.
    if (isTestOnly) {
      // Whatever the entries run that reaches the binding names it, which the hold below sees.
      if (!fromEntries.has(fileKey(node.file))) return 'none'
      const isHeld = isNamedFrom(node.key, isOutsideTests) || isNamedFrom(namespaceKey(node.file), isOutsideTests) || isNamedOutside(isNotExport)
      return isHeld ? 'none' : 'tests'
    }

    // A file's namespace read whole from elsewhere may read any of its exports.
    if (isNamedFrom(node.key, isOtherFile) || isNamedFrom(namespaceKey(node.file), isOtherFile)) return 'none'
    // A pattern is exported to be tested directly, so one no test reads asks for its test.
    // A test reading the pattern imports it, so another file names it and the check above already holds it.
    if (bindings.some((binding) => bindingAt(binding)?.isPattern && reached.has(binding))) return 'test'
    if (reached.has(node.key)) return 'none'
    if (isReached) return 'unexport'
    return isNamedOutside(isNotExport) ? 'none' : 'remove'
  }

  // Tests, hooks and describe bodies each run their own code, so one's walk never passes into another's body, as a describe body holding its tests.
  type Runner = { test: string; file: string; fn: string; isTest: boolean }
  const runners: Runner[] = []
  const insideOf = new Map<string, string[]>()
  for (const [file, { tests, hooks, inside }] of declared) {
    for (const [test, fn] of tests) runners.push({ test, file, fn, isTest: true })
    for (const [test, fn] of hooks) runners.push({ test, file, fn, isTest: false })
    for (const [group, inner] of inside) {
      const inners = insideOf.get(group)
      if (inners) inners.push(inner)
      else insideOf.set(group, [inner])
    }
  }
  const runnerBodies = new Set(runners.map(({ fn }) => fn))
  const runnersByBody = Map.groupBy(runners, ({ fn }) => fn)
  const runnerOrder = new Map(runners.map((runner, index) => [runner, index]))
  // Who names each node, read backward from a key to the runners whose walks reach it.
  let namersKept: Map<string, string[]> | null = null
  const namersOf = (): Map<string, string[]> => {
    if (namersKept) return namersKept
    namersKept = new Map()
    for (const [from, out] of edges) {
      for (const to of out) {
        const namers = namersKept.get(to)
        if (namers) namers.push(from)
        else namersKept.set(to, [from])
      }
    }

    return namersKept
  }
  // A test reading an exported pattern is the evidence its untested question closes on, so a removal keeps one such test for each pattern.
  // A reader crush cannot name as one test, a hook or a test with a computed title, is named by its file, whose every test then reads the pattern.
  // A runner's walk never passes into another runner's body, so the walk back from a key stops at the first body it meets, which is a reader, and goes no further.
  // The tests' own code has no readers, since a runner's reach leaves out every key in the tests.
  const readersKept = new Map<string, Runner[]>()
  const readersOf = (key: string): Runner[] => {
    const kept = readersKept.get(key)
    if (kept) return kept
    const readers: Runner[] = []
    if (!isInTests(key)) {
      const seen = new Set([key])
      const pending = [key]
      for (let at = pending.pop(); at !== undefined; at = pending.pop()) {
        for (const from of namersOf().get(at) ?? []) {
          if (seen.has(from)) continue
          seen.add(from)
          const bodies = runnersByBody.get(from)
          if (bodies) readers.push(...bodies)
          else pending.push(from)
        }
      }
      readers.sort((left, right) => (runnerOrder.get(left) ?? 0) - (runnerOrder.get(right) ?? 0))
    }
    readersKept.set(key, readers)
    return readers
  }
  const patternTestsOf = (binding: string): string[] => {
    const readers = readersOf(binding)
    return [...new Set(readers.map(({ test, file, isTest }) => (isTest && test ? test : file)))]
  }
  // The tests reaching code only tests reach, split into those reaching nothing else outside the tests, which go with it, and those also reaching live code, which only drop it.
  // Each file's nodes, grouped once, since a question of a file reads its own nodes alone.
  let nodesByFile: Map<string, SymbolNode[]> | null = null
  // A test file whose own top level reads the code, as a table of cases, drops it there rather than in any one test, so the holders at a test file's top level are listed once with what they name.
  let testTopLevel: [SymbolNode, ReadonlySet<string>][] | null = null
  const testTopLevelOf = (): [SymbolNode, ReadonlySet<string>][] => {
    if (testTopLevel) return testTopLevel
    testTopLevel = []
    for (const [from, out] of edges) {
      const holder = nodeAt(from)
      const isModuleLevel = holder.kind === 'file' || (holder.kind === 'binding' && holder.owner === fileKey(holder.file))
      if (isInTests(from) && isModuleLevel) testTopLevel.push([holder, out])
    }

    return testTopLevel
  }
  const testsOf = (node: SymbolNode): Pick<Unused, 'onlyTests' | 'sharedTests' | 'unnamedTests'> => {
    nodesByFile ??= Map.groupBy(nodes.values(), ({ file }) => file)
    // A file's code is everything it declares, an export's what the export leads to, less what the entries still run.
    const led = node.kind === 'file' ? (nodesByFile.get(node.file) ?? []).map(({ key }) => key) : [...reachedFrom(edges, [node.key])]
    // The tests' own code is never asked to go, so it is no dead code, and no runner body, each in a test file, is ever dead.
    const dead = new Set(led.filter((key) => !fromEntries.has(key) && !isInTests(key)))
    // The runners reaching any dead key, found from the keys rather than by scanning every runner's walk, kept in runner order.
    const reachingSet = new Set([...dead].flatMap(readersOf))
    const reachingAny = runners.filter((runner) => reachingSet.has(runner))
    const reaching = reachingAny.filter(({ test }) => test)
    // A test crush cannot name is told by its file, so the question never reads as having no tests.
    const unnamedTests = [...new Set(reachingAny.filter(({ test }) => !test).map(({ file }) => file))]
    // A test reaches only the dead code when, kept out of it, the test reaches nothing outside the tests, what the dead code calls not counting.
    const isAround = (key: string): boolean => !dead.has(key) && !runnerBodies.has(key)
    const reachingFns = new Set(reaching.map(({ fn }) => fn))
    // A runner's body is in the tests, so the walk stops once it meets a key outside them, and each runner is walked once, though a group asks again of the tests inside it.
    const ownOnly = new Map<string, boolean>()
    const isOwnOnly = (fn: string): boolean => {
      const kept = ownOnly.get(fn)
      if (kept !== undefined) return kept
      let isOnlyTests = true
      const seen = new Set([fn])
      const pending = [fn]
      for (let at = pending.pop(); isOnlyTests && at !== undefined; at = pending.pop()) {
        for (const next of edges.get(at) ?? []) {
          if (seen.has(next) || !isAround(next)) continue
          if (!isInTests(next)) isOnlyTests = false
          seen.add(next)
          pending.push(next)
        }
      }
      ownOnly.set(fn, isOnlyTests)
      return isOnlyTests
    }
    // A group goes whole, so it is under remove only when every test and hook inside it is too.
    const isOnly = ({ fn }: Runner): boolean => isOwnOnly(fn) && (insideOf.get(fn) ?? []).every((inner) => reachingFns.has(inner) && isOwnOnly(inner))
    const readingFiles = new Set<string>()
    for (const [holder, out] of testTopLevelOf()) {
      if ([...out].some((to) => dead.has(to) && nodeAt(to).kind !== 'file')) readingFiles.add(holder.file)
    }
    const byOwnership = Map.groupBy(reaching, isOnly)
    const titles = (each: Runner[] = []): string[] => each.map(({ test }) => test)
    return { onlyTests: titles(byOwnership.get(true)), sharedTests: [...titles(byOwnership.get(false)), ...readingFiles], unnamedTests }
  }

  const unused: Unused[] = []
  const patternTests = new Map<string, string[]>()
  for (const node of nodes.values()) {
    const patterns = node.kind === 'export' ? node.bindings.flatMap((binding) => bindingAt(binding) ?? []).filter(({ isPattern }) => isPattern) : []
    const readers = [...new Set(patterns.flatMap((pattern) => patternTestsOf(pattern.key)))]
    if (readers.length) patternTests.set(node.key, readers)
    const ask = askOf(node)
    if (ask === 'none') continue
    // A removal names the imports only its bindings read, every merged declaration's among them, so removing them together leaves nothing unread.
    const removed = (node.kind === 'export' ? node.bindings : [node.key]).flatMap((key) => bindingAt(key) ?? [])
    const tests = ask === 'tests' ? testsOf(node) : { onlyTests: [], sharedTests: [], unnamedTests: [] }
    unused.push({ key: node.key, ask, alongside: ask === 'remove' ? [...new Set(removed.flatMap(({ alongside }) => alongside))] : [], ...tests })
  }

  return { unused, patternTests }
}

// One node as the record keeps it, with its question, if any, beside it.
export type ReachNode = {
  key: string
  file: string
  kind: (typeof reachKinds)[number]
  name: string
  line: number
  parsed: boolean
  ask: ReachAsk
  alongside: string
  onlyTests: string
  sharedTests: string
  unnamedTests: string
  patternTests: string
}

export type ReachEdge = { fromKey: string; toKey: string }

export type Reach = { nodes: ReachNode[]; edges: ReachEdge[] }

// The graph and its questions as the record's rows, each list joined by `, ` for imports and by lines for tests.
export const reachOf = (symbols: SymbolGraph, { unused, patternTests }: UnusedOutput): Reach => {
  const asked = new Map(unused.map((each) => [each.key, each]))
  const parsedOf = (file: string): boolean => {
    const node = symbols.nodes.get(fileKey(file))
    return node?.kind === 'file' && node.parsed
  }
  return {
    nodes: [...symbols.nodes.values()].map((node) => {
      const question = asked.get(node.key)
      return {
        key: node.key,
        file: node.file,
        kind: node.kind === 'namespace' ? 'export' : node.kind,
        name: node.name,
        line: node.line,
        parsed: parsedOf(node.file),
        ask: question?.ask ?? 'none',
        alongside: (question?.alongside ?? []).join(', '),
        onlyTests: (question?.onlyTests ?? []).join('\n'),
        sharedTests: (question?.sharedTests ?? []).join('\n'),
        unnamedTests: (question?.unnamedTests ?? []).join('\n'),
        patternTests: (patternTests.get(node.key) ?? []).join('\n'),
      }
    }),
    edges: [...symbols.edges].flatMap(([fromKey, out]) => [...out].map((toKey) => ({ fromKey, toKey }))),
  }
}

// What turns one graph into the next: the nodes and edges gone, the nodes new or changed, and the edges new.
export type ReachChanges = { removedNodes: string[]; savedNodes: ReachNode[]; removedEdges: ReachEdge[]; addedEdges: ReachEdge[] }

const edgeId = ({ fromKey, toKey }: ReachEdge): string => JSON.stringify([fromKey, toKey])

// Each node is compared field by field, so a replan that changes one file rewrites only that file's rows and whatever its change moved.
export const reachChangesOf = (before: Reach, after: Reach): ReachChanges => {
  const oldNodes = new Map(before.nodes.map((node) => [node.key, node]))
  const newKeys = new Set(after.nodes.map(({ key }) => key))
  const isSame = (node: ReachNode): boolean => {
    const old = oldNodes.get(node.key)
    if (!old) return false
    return (
      old.file === node.file &&
      old.kind === node.kind &&
      old.name === node.name &&
      old.line === node.line &&
      old.parsed === node.parsed &&
      old.ask === node.ask &&
      old.alongside === node.alongside &&
      old.onlyTests === node.onlyTests &&
      old.sharedTests === node.sharedTests &&
      old.unnamedTests === node.unnamedTests &&
      old.patternTests === node.patternTests
    )
  }
  const oldEdges = new Set(before.edges.map(edgeId))
  const newEdges = new Set(after.edges.map(edgeId))
  return {
    removedNodes: before.nodes.filter(({ key }) => !newKeys.has(key)).map(({ key }) => key),
    savedNodes: after.nodes.filter((node) => !isSame(node)),
    removedEdges: before.edges.filter((edge) => !newEdges.has(edgeId(edge))),
    addedEdges: after.edges.filter((edge) => !oldEdges.has(edgeId(edge))),
  }
}
