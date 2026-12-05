import { posix } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { parse } from '../../utils/ast.ts'
import { symbolGraphOf } from '../symbols/symbols.ts'
import { type SymbolNode, type FileSymbols, fileSymbolsOf, type FileSymbolsInput, type FileTree, fileTreeOf } from '../symbols/file.ts'
import { decodeReachKey, exportKey, fileKey } from '../symbols/keys.ts'
import { scanOf } from '../symbols/file.testing.ts'
import { runnersOf } from './tests.ts'
import type { SymbolGraph } from '../symbols/symbols.ts'
import { fixturePattern, type Reach, type ReachNode, reachChangesOf, reachOf, unusedOf, type UnusedOutput } from './unused.ts'

type File = { path: string; source: string; root?: 'entry' | 'test' }

// The joined graph of some files and what the entries and tests leave unused in it.
const unusedOfFiles = (files: File[]): { symbols: SymbolGraph; output: UnusedOutput } => {
  const inputs = files.map(({ path, source }) => {
    const { data: parsed } = parse(source, path)
    const scan: FileSymbolsInput['scan'] = parsed && scanOf(parsed)
    return { path, source, scan }
  })
  const roots = new Map(files.flatMap(({ path, root }) => (root ? [[path, root] as const] : [])))
  const paths = new Set(files.map(({ path }) => path))
  const resolve = (from: string, specifier: string): string | null => {
    if (!specifier.startsWith('.')) return null
    const path = posix.join(posix.dirname(from), specifier.replace(/\?.*$/, ''))
    const typescript = path.replace(/\.([cm]?)js$/, '.$1ts')
    return [path, typescript].find((candidate) => paths.has(candidate)) ?? null
  }
  const trees = new Map(inputs.map(({ path, scan }) => [path, scan && fileTreeOf(path, scan)]))
  const treeOf = (path: string): FileTree | null => trees.get(path) ?? null
  const symbols = symbolGraphOf({ files: inputs.map((input) => fileSymbolsOf(input.path, input.source, treeOf(input.path))), roots, resolve })
  const runners = new Map(inputs.filter(({ path }) => roots.get(path) === 'test').map(({ path }) => [path, runnersOf(path, treeOf(path))]))
  return { symbols, output: unusedOf({ symbols, roots, runners }) }
}

const reachOfFiles = (files: File[]): Reach => {
  const { symbols, output } = unusedOfFiles(files)
  return reachOf(symbols, output)
}

// Each question unusedOf asks, read from its own list rather than the rows, so a question with no ask shows.
const askedOf = (files: File[]): string[] => {
  const { symbols, output } = unusedOfFiles(files)
  return output.unused.map(({ key, ask }) => {
    const node = symbols.nodes.get(key)
    return `${ask} ${node?.kind} ${node?.file} ${node?.name}`
  })
}

describe('fixturePattern', () => {
  it('matches a path inside a fixtures folder at any depth, never a file merely named for fixtures', { meta: { steps: 0 } }, () => {
    expect(['fixtures/a.ts', 'src/rule/fixtures/good/a.ts', 'src/fixtures.ts', 'src/myfixtures/a.ts'].map((path) => fixturePattern.test(path))).toEqual([true, true, false, false])
  })
})

describe('reachChangesOf', () => {
  it('names only the nodes and edges that changed between two graphs', { meta: { steps: 33 } }, () => {
    const nodeOf = (key: string, ask: 'none' | 'remove' = 'none'): ReachNode => ({
      key,
      file: 'a.ts',
      kind: 'file' as const,
      name: key,
      line: 1,
      parsed: true,
      ask,
      alongside: '',
      onlyTests: '',
      sharedTests: '',
      unnamedTests: '',
      patternTests: '',
    })
    const before = {
      nodes: [nodeOf('gone'), nodeOf('same'), nodeOf('moved')],
      edges: [
        { fromKey: 'same', toKey: 'gone' },
        { fromKey: 'same', toKey: 'moved' },
      ],
    }
    const after = {
      nodes: [nodeOf('same'), nodeOf('moved', 'remove'), nodeOf('new')],
      edges: [
        { fromKey: 'same', toKey: 'moved' },
        { fromKey: 'same', toKey: 'new' },
      ],
    }
    const changes = reachChangesOf(before, after)
    expect([changes.removedNodes, changes.savedNodes.map(({ key }) => key), changes.removedEdges, changes.addedEdges]).toEqual([['gone'], ['moved', 'new'], [{ fromKey: 'same', toKey: 'gone' }], [{ fromKey: 'same', toKey: 'new' }]])
  })

  it('names an edge gone and an edge new between graphs whose nodes all match', { meta: { steps: 17 } }, () => {
    const node: ReachNode = { key: 'k', file: 'a.ts', kind: 'file', name: 'n', line: 1, parsed: true, ask: 'none', alongside: '', onlyTests: '', sharedTests: '', unnamedTests: '', patternTests: '' }
    // Each graph holds its own copies, since an object shared between the arguments leaves the call out of the recorded paths.
    const graphOf = (edge: string): Reach => ({ nodes: [{ ...node }], edges: ['kept', edge].map((toKey) => ({ fromKey: 'k', toKey })) })
    const changes = reachChangesOf(graphOf('old'), graphOf('new'))
    expect(changes).toEqual({ removedNodes: [], savedNodes: [], removedEdges: [{ fromKey: 'k', toKey: 'old' }], addedEdges: [{ fromKey: 'k', toKey: 'new' }] })
  })

  it('saves a node again when any one of its fields changes, and never one whose fields all match', { meta: { steps: 156 } }, () => {
    const base: ReachNode = { key: 'k', file: 'a.ts', kind: 'file', name: 'n', line: 1, parsed: true, ask: 'none', alongside: '', onlyTests: '', sharedTests: '', unnamedTests: '', patternTests: '' }
    const changed: Partial<ReachNode>[] = [
      { file: 'b.ts' },
      { kind: 'export' },
      { name: 'm' },
      { line: 2 },
      { parsed: false },
      { ask: 'remove' },
      { alongside: 'x' },
      { onlyTests: 't' },
      { sharedTests: 't' },
      { unnamedTests: 't' },
      { patternTests: 't' },
      {},
    ]
    const saved = changed.map((change) => reachChangesOf({ nodes: [base], edges: [] }, { nodes: [{ ...base, ...change }], edges: [] }).savedNodes.length)
    expect(saved).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0])
  })
})

describe(
  'reachOf',
  {
    meta: {
      justifies: [
        {
          id: 'tell|src/graph/unused/unused.ts|unusedOf.testsOf|1|nodesByFile ??= Map.groupBy(nodes.values(), ({ file }) => file)',
          basis: '8f1ec8f5deec3e699a604547f89e96f93b557f49d04bb826b90e80bfaf8ba671',
          reason: 'each file has the same nodes however often they are grouped, so grouping again on every question gives the same groups',
        },
        {
          id: 'tell|src/graph/unused/unused.ts|unusedOf.testsOf|1|[]',
          basis: '102a5a72b84e1ff20d8bd8bd131deeb1869a8afed0d526453e129f8752775522',
          reason: 'the set is matched only against runners, and a stray entry that is no runner matches none, so the runners reaching dead code are the same',
        },
        {
          id: 'crush|src/graph/unused/unused.ts|unusedOf.testsOf|1|nodesByFile ??= Map.groupBy(nodes.values(), ({ file }) => file)',
          basis: '7cf109c574913c2ca998ef1f2eb5793b3abe000e4a25d444ab680b45222a5330',
          reason: 'each file has the same nodes however often they are grouped, so keeping the grouping only spares grouping again',
        },
        {
          id: 'crush|src/graph/unused/unused.ts|unusedOf.testsOf|1|[]',
          basis: 'ce04ccc6817e796552f3abb559b3e95181e17a13c13b280c5ced09141123d748',
          reason: 'a dead key no runner reaches adds nothing a runner can match, with or without the empty fallback, so the set of runners reaching dead code is the same',
        },
        {
          id: 'side|src/graph/unused/unused.ts|unusedOf.reachOf|1|runnerReach ??= new Map(runners.map((runner) => [runner, [...reachedFrom(edges, [runner.fn], isNotRunner)].filter((key) => !isInTests(key))]))',
          basis: '7b698f882fce03c4f618db1d49ddff7adea511445dd1e96a58db0896a5102817',
          reason: 'each runner reaches the same keys however often the walks are made, so keeping them only spares walking again',
        },
        {
          id: 'reach|src/graph/unused/unused.ts|unusedOf.testsOf|0|[]',
          basis: '4ca5fddc2aa6d68d1939b35ffede1762736151cfa58c01427f45beea0c269c5e',
          reason: 'every file of the graph has its file node, so its group always exists and the empty fallback only narrows the type',
        },
        {
          id: 'same-result|src/graph/unused/unused.ts|unusedOf|3|namedBy.get(to)',
          basis: '58830008bcff168e03ba11ea57d236cf935bd598d4e04b0fc7d03e93610ed7dc',
          reason: 'a project with nothing unused asks nothing however its graph is shaped, so two such projects give the same empty answer by different paths, while projects with unused code take the same paths and ask',
        },
        {
          id: 'reach|src/graph/unused/unused.ts|unusedOf.askOf|0|?.',
          basis: '032fc498b56ed2573cca89ae9cc64d5bc5c7c5191521871a93a92504f8d669f0',
          reason: 'every key an export holds is a binding node, so the lookup always finds one and the optional chain only narrows the type',
        },
        {
          id: 'reach|src/graph/unused/unused.ts|unusedOf|4|[]',
          basis: 'fca6a9a58457c9c6d780fbfdffafb1e12be1bc389d5f19f6f699044ee0667256',
          reason: 'every key an export or a binding question holds is a binding node, so the lookup always finds one and the empty fallback only narrows the type',
        },
        {
          id: 'tell|src/graph/unused/unused.ts|unusedOf|5|[]',
          basis: 'd79675b1df20957bb5607c448ab68a063288f3265296fbc6da0e9342176f7598',
          reason: 'a node that is no export has no patterns, and a stray entry in their place is no binding, so the pattern filter drops it and no reader is named',
        },
        {
          id: 'same-result|src/graph/unused/unused.ts|unusedOf|0|declared',
          basis: '7cbcf7b48c5c441f95e341c2c80db3d977e6aca4594942e22129343e4da6696f',
          reason: 'a project with nothing unused asks nothing however its graph is shaped, so two such projects give the same empty answer by different paths, while projects with unused code take the same paths and ask',
        },
        {
          id: "same-result|src/graph/unused/unused.ts|unusedOf|0|namer.kind === 'namespace'",
          basis: '37b2e5b65c600b68de8a378e3553ff394bfc78cff98eb3b7342723f8f3f054b4',
          reason: 'a project with nothing unused asks nothing however its graph is shaped, so two such projects give the same empty answer by different paths, while projects with unused code take the same paths and ask',
        },
        {
          id: 'same-result|src/graph/unused/unused.ts|unusedOf|1|namedBy.get(to)',
          basis: 'd0556c740863e6b64e4b2c7b07943821404052686a44a0744aba5c99f300fbc2',
          reason: 'a project with nothing unused asks nothing however its graph is shaped, so two such projects give the same empty answer by different paths, while projects with unused code take the same paths and ask',
        },
        {
          id: 'same-result|src/graph/unused/unused.ts|unusedOf|0|nodes.get(key)',
          basis: 'd43ec452706f60e90f68a279c8dd8f5b124d9796f0d378c6f50896cb3da0d7b2',
          reason: 'a project with nothing unused asks nothing however its graph is shaped, so two such projects give the same empty answer by different paths, while projects with unused code take the same paths and ask',
        },
        {
          id: 'same-result|src/graph/unused/unused.ts|unusedOf|2|namedBy.get(to)',
          basis: 'e55304d67c9b4eebb59e1b1d5f7874bd230125f6b5b63ea11ebc6edf3f85c6a3',
          reason: 'a project with nothing unused asks nothing however its graph is shaped, so two such projects give the same empty answer by different paths, while projects with unused code take the same paths and ask',
        },
        {
          id: 'same-result|src/graph/unused/unused.ts|unusedOf|1|kind === root',
          basis: '973ef7410e48bfceff9e7d0d270d12fbb6e95e07fef40b4853e4b1c18364fa45',
          reason: 'a project with nothing unused asks nothing whatever roots it has, so two such projects with different roots give the same empty answer by different paths',
        },
        {
          id: 'tell|src/graph/unused/unused.ts|unusedOf.isNamedFrom|0|[]',
          basis: 'fe172ccafb06ec939cf3d4771380a65dd46449ca756f58eae72ea8e298afc44c',
          reason: 'a stray first entry names no node and so has no namers, so the walk finds nothing more',
        },
        {
          id: 'same-result|src/graph/unused/unused.ts|unusedOf|0|kind === root',
          basis: 'f07f6d7241a7f983ed4484c14e0d71eec1cf0eeebad654e1e5c147dd3f217dcc',
          reason: 'a project with nothing unused asks nothing whatever roots it has, so two such projects with different roots give the same empty answer by different paths',
        },
        {
          id: 'behavior|src/graph/unused/unused.ts|unusedOf.bindingAt|0|null',
          basis: 'c4eee851f89a0f95d77003514e38f1cceb05ee68e16ef898bb04d0e947a41338',
          reason: 'a missing binding has no import list, and its one caller reads a missing list as empty, so no output differs whatever stands for no binding',
        },
        {
          id: 'tell|src/graph/unused/unused.ts|unusedOf.askOf.isOtherFile|1|from.file !== node.file',
          basis: 'de31dfb453483d8f6403d673e3e49e417b00b3476f3568930a6bc7008e2eb05e',
          reason: 'only a module importing itself names its own file or exports, and its namespace read reaches every export anyway, so no question differs',
        },
        {
          id: 'tell|src/graph/unused/unused.ts|unusedOf|1|[]',
          basis: 'f2c4884144fed7bc1e4819da7ac9be5add9cddabd68bd04269ac813f1f77ca66',
          reason: 'a stray first runner has no body and no file, so it reaches nothing and is named by nothing, and the starting list only begins empty',
        },
        {
          id: 'tell|src/graph/unused/unused.ts|unusedOf|2|[]',
          basis: '0000000000000000000000000000000000000000000000000000000000000000',
          reason: "a group's list of runners inside it begins empty, and a stray first entry is a body no runner has, which no walk reaches",
        },
        {
          id: 'tell|src/graph/unused/unused.ts|unusedOf.reachOf|1|runnerReach ??= new Map(runners.map((runner) => [runner, [...reachedFrom(edges, [runner.fn], isNotRunner)].filter((key) => !isInTests(key))]))',
          basis: '286312ca48eda08322d3d051bc7a4e637ba43cf1f5e1d4250d703986495742b6',
          reason: 'each runner reaches the same keys however often the walks are made, and they are looked up only by keys outside the tests, so keeping them or dropping test keys changes no result',
        },
        {
          id: 'tell|src/graph/unused/unused.ts|unusedOf.reachOf|0|[...reachedFrom(edges, [runner.fn], isNotRunner)].filter((key) => !isInTests(key))',
          basis: '905fd55f1b867312feb88b87b7ce7b6e604b64e1611ad5acacb89091e7e38a3f',
          reason: 'each runner reaches the same keys however often the walks are made, and they are looked up only by keys outside the tests, so keeping them or dropping test keys changes no result',
        },
        {
          id: 'crush|src/graph/unused/unused.ts|unusedOf.testsOf.isAround|0|isNotRunner(key)',
          basis: '087cc208747bac9ad6b8170dbd0b978b88b60a9a1acc13688617eb8e1908b8f5',
          reason: 'dead code leaves out the tests own code, and every runner body sits in a test file, so no runner body is dead and the runner check only spares a lookup',
        },
        {
          id: "crush|src/graph/unused/unused.ts|unusedOf|0|node.kind === 'export'",
          basis: '3fdce04e9a4e1f2f002be5088164b448a4dfc7dc9309f835bcb704558ffe7d2b',
          reason: "only an export carries a binding field, and any other node's missing binding finds no binding node, so the kind check only narrows the type",
        },
        {
          id: "crush|src/graph/unused/unused.ts|unusedOf.askOf|0|node.kind !== 'export'",
          basis: 'fb677dfb2a44a5f382249a39b21551c8d802d2f7fb7de22742b2feaddc50a221',
          reason: 'only an export carries isOwn, and any other kind has none, so the kind check only narrows the type',
        },
        {
          id: 'reach|src/graph/unused/unused.ts|unusedOf.askOf.isOutsideTests|0|isOtherFile(from)',
          basis: '2c86c554ec10d6210e40925fd730de8cfbc8fd95c6b810bc9a79bbf9b102c728',
          reason: 'only a module importing itself names its own file or exports, and its namespace read reaches every export anyway, so no question differs',
        },
        {
          id: 'crush|src/graph/unused/unused.ts|unusedOf.reachOf|1|runnerReach ??= new Map(runners.map((runner) => [runner, [...reachedFrom(edges, [runner.fn], isNotRunner)].filter((key) => !isInTests(key))]))',
          basis: 'd83677247159aea5c76423f3d555116dcc134d2e35e221f04e2e2f226ec01350',
          reason: 'each runner reaches the same keys however often the walks are made, so keeping them only spares walking again',
        },
        {
          id: 'crush|src/graph/unused/unused.ts|unusedOf.readersOf|1|readersKept',
          basis: '94aaca37324295fe8d8ec95e342ab5b62899d7a542db70e1e3c5c402b3bab7f5',
          reason: 'each key has the same readers however often the lookup is built, so keeping it only spares building it again',
        },
        {
          id: 'crush|src/graph/unused/unused.ts|unusedOf.reachOf|0|!isInTests(key)',
          basis: 'e1ae4930c60595b5d973e35a1e66a8672de0ffda79c869ff9150d5babf7d86ce',
          reason: 'the walks are looked up only by keys outside the tests, so dropping the tests own keys only keeps each list short',
        },
        {
          id: "side|src/graph/unused/unused.ts|unusedOf.isParsed|0|node.kind === 'file'",
          basis: '21f7754210fe6d9ec9fde3f58b93ef7a521c729c188210d27f95acdf65d93fae',
          reason: 'every file a node belongs to has its file node, so the file lookup always finds one',
        },
        {
          id: "side|src/graph/unused/unused.ts|reachOf.parsedOf|0|node?.kind === 'file'",
          basis: '78fb102086edc736bb5aa053e7d5b419f8475d7c36046801a66588946bed7f6c',
          reason: 'every file a node belongs to has its file node, so the file lookup always finds one',
        },
        {
          id: 'reach|src/graph/unused/unused.ts|unusedOf.nodeAt|0|noNode',
          basis: 'f1d46beca3956144fa3acec16091f78e7eb32e11611c90d8be2c68faee883ce9',
          reason: "the join drops every edge into a node it never made, and every node's file has its file node, so each key looked up has a node and the fallback never runs",
        },
        {
          id: 'reach|src/graph/unused/unused.ts|reachOf.parsedOf|0|?.',
          basis: 'd22dead8118015ba488bf23852c1c27853b705e5cdf4ffeed0a5e0b6f9faccbd',
          reason: 'every file a node belongs to has its file node, so the file lookup always finds one',
        },
        {
          id: 'same-result|src/graph/unused/unused.ts|unusedOf|0|namedBy.get(to)',
          basis: '088a968983f2685a55c12f1075da69419e026cecdf8369c577639896c31cb2c3',
          reason: 'the first namer of a node starts its list, which an empty list and a missing one give alike',
        },
      ],
    },
  },
  () => {
    it('keeps a named star import separate from a namespace import', { meta: { steps: 5428 } }, () => {
      const library = { path: 'a.ts', source: 'const selected = 1; export { selected as "*" }; export const abandoned = 2' }
      const named = askedOf([library, { path: 'main.ts', source: 'import { "*" as picked } from "./a.ts"; console.log(picked)', root: 'entry' }])
      const namespace = askedOf([library, { path: 'main.ts', source: 'import * as whole from "./a.ts"; console.log(whole)', root: 'entry' }])
      expect({ named, namespace }).toEqual({ named: ['remove export a.ts abandoned'], namespace: [] })
    })

    it('keeps an export name and a file path containing colons separate', { meta: { steps: 1742 } }, () => {
      const { nodes } = reachOfFiles([
        { path: 'a.ts', source: 'const x = 1; export { x as "b.ts:x" }' },
        { path: 'a.ts:b.ts', source: 'export const x = 2' },
      ])
      const exports = nodes.filter(({ kind, name }) => kind === 'export' && name !== '*')
      expect(exports.map(({ file, name }) => [file, name])).toEqual([
        ['a.ts', 'b.ts:x'],
        ['a.ts:b.ts', 'x'],
      ])
    })

    it('asks to remove a file no entry or test imports', { meta: { steps: 1140 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import './used.ts'", root: 'entry' },
        { path: 'src/used.ts', source: '' },
        { path: 'src/lost.ts', source: 'export const a = 1' },
      ])
      expect(asked).toEqual(['remove file src/lost.ts src/lost.ts'])
    })

    it('asks to remove an export nothing reads, in its file or elsewhere', { meta: { steps: 2501 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { used } from './lib.ts'\nused()", root: 'entry' },
        { path: 'src/lib.ts', source: 'export const used = () => 1\nexport const unused = () => 2' },
      ])
      expect(asked).toEqual(['remove export src/lib.ts unused'])
    })

    it('asks to unexport an export only its own file reads, a value as well as a function', { meta: { steps: 3847 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { check } from './lib.ts'\ncheck(1)", root: 'entry' },
        { path: 'src/lib.ts', source: 'export const limit = 3\nexport const helper = () => limit\nexport const check = (n: number) => n < helper()' },
      ])
      expect(asked).toEqual(['unexport export src/lib.ts limit', 'unexport export src/lib.ts helper'])
    })

    it('asks for a test of an exported pattern no test reads, rather than its removal', { meta: { steps: 3123 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { check } from './lib.ts'\ncheck('a')", root: 'entry' },
        { path: 'src/lib.ts', source: 'export const wordPattern = /\\w+/\nexport const check = (text: string) => wordPattern.test(text)' },
      ])
      expect(asked).toEqual(['test export src/lib.ts wordPattern'])
    })

    it('asks once of an export a specifier or a default names, never again of the binding it names', { meta: { steps: 2369 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import './lib.ts'", root: 'entry' },
        { path: 'src/lib.ts', source: 'const f = () => 1\nconst g = () => 2\nexport { f }\nexport default g' },
      ])
      expect(asked).toEqual(['remove export src/lib.ts f', 'remove export src/lib.ts default'])
    })

    it('asks to remove a binding nothing reads', { meta: { steps: 2175 } }, () => {
      const asked = askedOf([{ path: 'src/main.ts', source: 'const kept = () => 1\nconst dropped = () => 2\nexport const run = () => kept()', root: 'entry' }])
      expect(asked).toEqual(['remove binding src/main.ts dropped'])
    })

    it("asks nothing of a loop head's item the body never reads, which the loop needs declared", { meta: { steps: 2476 } }, () => {
      expect(askedOf([{ path: 'src/main.ts', source: 'export const count = (o: object) => {\n  let n = 0\n  for (const _key in o) n++\n  return n\n}', root: 'entry' }])).toEqual([])
    })

    it('asks nothing of a `using` binding nothing reads, which its scope disposes on exit', { meta: { steps: 3043 } }, () => {
      const source = 'const open = () => ({ [Symbol.dispose]: () => 1 })\nexport const run = async () => {\n  using _held = open()\n  await using _waited = open()\n}'
      expect(askedOf([{ path: 'src/main.ts', source, root: 'entry' }])).toEqual([])
    })

    it('reaches a function handed to another as an argument', { meta: { steps: 1926 } }, () => {
      expect(askedOf([{ path: 'src/main.ts', source: 'const handler = () => 1\nexport const run = () => [1].map(handler)', root: 'entry' }])).toEqual([])
    })

    it('reaches an export through a re-export and a star, asking nothing of what an unread re-export still names', { meta: { steps: 5183 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { a, b } from './index.ts'\na()\nb()", root: 'entry' },
        { path: 'src/index.ts', source: "export { a, c } from './a.ts'\nexport * from './b.ts'" },
        { path: 'src/a.ts', source: 'export const a = () => c()\nexport const c = () => 1' },
        { path: 'src/b.ts', source: 'export const b = () => 1' },
      ])
      expect(asked).toEqual(['remove export src/index.ts c'])
    })

    it('reaches only the static member a namespace import reads', { meta: { steps: 2588 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import * as lib from './lib.ts'\nlib.a()", root: 'entry' },
        { path: 'src/lib.ts', source: 'export const a = () => 1\nexport const b = () => 2' },
      ])
      expect(asked).toEqual(['remove export src/lib.ts b'])
    })

    it("asks nothing of a test file's own code, only whether what it alone reaches goes with it", { meta: { steps: 2357 } }, () => {
      const asked = askedOf([
        { path: 'src/lib.ts', source: 'export const a = () => 1' },
        { path: 'src/lib.test.ts', source: "import { a } from './lib.ts'\nconst unused = 1\na()", root: 'test' },
      ])
      expect(asked).toEqual(['tests file src/lib.ts src/lib.ts'])
    })

    it('reaches every export of an entry, since the runtime calls them', { meta: { steps: 1503 } }, () => {
      expect(askedOf([{ path: 'src/worker.ts', source: 'export default { fetch: () => 1 }\nexport const extra = () => 2', root: 'entry' }])).toEqual([])
    })

    it('reaches a value imported only for its type, by `import type` or by `typeof` on a value import', { meta: { steps: 3654 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import type { kinds } from './lib.ts'\nimport { other } from './lib.ts'\nexport type Kind = (typeof kinds)[number] | typeof other", root: 'entry' },
        { path: 'src/lib.ts', source: "export const kinds = ['a'] as const\nexport const other = 1" },
      ])
      expect(asked).toEqual([])
    })

    it('keeps a file that does not parse as unparsed and asks nothing of it', { meta: { steps: 81 } }, () => {
      const { nodes } = reachOfFiles([{ path: 'src/broken.ts', source: 'export const = ' }])
      expect(nodes.map(({ kind, parsed, ask }) => [kind, parsed, ask])).toEqual([
        ['file', false, 'none'],
        ['export', false, 'none'],
      ])
    })

    it('loads a file a dynamic import, a plain template, a worker URL, a query suffix, a type re-export or a type import names', { meta: { steps: 6015 } }, () => {
      const asked = askedOf([
        {
          path: 'src/main.ts',
          source:
            "export const a = () => import('./a.ts')\nexport const b = () => import(`./b.ts`)\nexport const c = new URL('./c.ts', import.meta.url)\nimport d from './d.ts?raw'\nexport { d }\nexport type * from './e.ts'\nexport type F = typeof import('./f.ts')",
          root: 'entry',
        },
        ...['a', 'b', 'c', 'd', 'e', 'f'].map((name) => ({ path: `src/${name}.ts`, source: name === 'd' ? 'export default 1' : '' })),
      ])
      expect(asked).toEqual([])
    })

    it('loads every file an `import.meta.glob` matches, and only those', { meta: { steps: 2111 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "export const pages = import.meta.glob('./pages/*.ts')", root: 'entry' },
        { path: 'src/pages/a.ts', source: 'export const a = 1' },
        { path: 'src/other.ts', source: '' },
      ])
      expect(asked).toEqual(['remove file src/other.ts src/other.ts'])
    })

    it('loads what a root-level glob matches, leaving out a negated pattern and reading a leading `/` from the root', { meta: { steps: 2043 } }, () => {
      const asked = askedOf([
        { path: 'main.ts', source: "export const pages = import.meta.glob(['./pages/*.ts', '!./pages/skip.ts', '/lib/*.ts'])", root: 'entry' },
        { path: 'pages/a.ts', source: '' },
        { path: 'pages/skip.ts', source: '' },
        { path: 'lib/b.ts', source: '' },
      ])
      expect(asked).toEqual(['remove file pages/skip.ts pages/skip.ts'])
    })

    it('asks to remove an export behind an `export *` barrel that nothing reads through it', { meta: { steps: 2936 } }, () => {
      const asked = askedOf([
        { path: 'src/m.ts', source: "import { a } from './i.ts'\na()", root: 'entry' },
        { path: 'src/i.ts', source: "export * from './a.ts'" },
        { path: 'src/a.ts', source: 'export const a = () => 1\nexport const z = () => 2' },
      ])
      expect(asked).toEqual(['remove export src/a.ts z'])
    })

    it('asks nothing of an export a namespace import reads through a barrel, by member or whole, even from unreached code', { meta: { steps: 7958 } }, () => {
      const asked = askedOf([
        { path: 'src/m.ts', source: "import { a } from './i.ts'\na()\nimport './uses.ts'", root: 'entry' },
        { path: 'src/uses.ts', source: "import * as ns from './i.ts'\nimport * as whole from './j.ts'\nconst byMember = () => ns.z\nconst byWhole = () => Object.keys(whole)\nexport const run = () => [byMember, byWhole]" },
        { path: 'src/i.ts', source: "export * from './a.ts'" },
        { path: 'src/j.ts', source: "export * from './b.ts'" },
        { path: 'src/a.ts', source: 'export const a = () => 1\nexport const z = () => 2' },
        { path: 'src/b.ts', source: 'export const y = () => 3' },
      ])
      expect(asked).toEqual(['remove export src/uses.ts run'])
    })

    it('asks of a file or export only tests reach to go with its tests, never of a pattern or helper code the entries run', { meta: { steps: 6935 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { run } from './lib.ts'\nrun('a')", root: 'entry' },
        { path: 'src/lib.ts', source: 'export const wordPattern = /\\w+/\nexport const run = (text: string) => wordPattern.test(text)\nexport const extra = () => 1' },
        { path: 'src/spare.ts', source: 'export const spare = () => 1' },
        { path: 'src/lib.test.ts', source: "import { wordPattern, extra } from './lib.ts'\nimport { spare } from './spare.ts'\n;[wordPattern, extra, spare]", root: 'test' },
      ])
      expect(asked).toEqual(['tests export src/lib.ts extra', 'tests file src/spare.ts src/spare.ts'])
    })

    it('names the tests that reach only the test-only code, and those that also reach live code, never a whole shared test file', { meta: { steps: 8229 } }, () => {
      const { nodes } = reachOfFiles([
        { path: 'src/main.ts', source: "import { live } from './live.ts'\nlive()", root: 'entry' },
        { path: 'src/live.ts', source: 'export const live = () => 1' },
        { path: 'src/dead.ts', source: 'export const dead = () => 2' },
        {
          path: 'src/all.test.ts',
          source: "import { live } from './live.ts'\nimport { dead } from './dead.ts'\ndescribe('mutators', () => {\n  it('runs live', () => live())\n  it('runs dead', () => dead())\n  it('runs both', () => [live(), dead()])\n})",
          root: 'test',
        },
      ])
      const asked = nodes.filter(({ ask }) => ask !== 'none').map(({ key, onlyTests, sharedTests }) => [key, onlyTests, sharedTests])
      expect(asked).toEqual([['["file","src/dead.ts"]', 'src/all.test.ts::mutators > runs dead', 'src/all.test.ts::mutators > runs both']])
    })

    it('names only the tests reaching the test-only code itself, never those reaching just the live helpers it calls', { meta: { steps: 8327 } }, () => {
      const { nodes } = reachOfFiles([
        { path: 'src/main.ts', source: "import { helper } from './helper.ts'\nhelper()", root: 'entry' },
        { path: 'src/helper.ts', source: 'export const helper = () => 1' },
        { path: 'src/lib.ts', source: "import { helper } from './helper.ts'\nexport const live = () => 1\nexport const dead = () => helper()" },
        { path: 'src/main2.ts', source: "import { live } from './lib.ts'\nlive()", root: 'entry' },
        { path: 'src/all.test.ts', source: "import { helper } from './helper.ts'\nimport { dead } from './lib.ts'\nit('runs helper', () => helper())\nit('runs dead', () => dead())", root: 'test' },
      ])
      const asked = nodes.filter(({ ask }) => ask !== 'none').map(({ key, onlyTests, sharedTests }) => [key, onlyTests, sharedTests])
      expect(asked).toEqual([['["export","src/lib.ts","dead"]', 'src/all.test.ts::runs dead', '']])
    })

    // The dead file and a live one, with a test file whose tests the cases below write.
    // Read from unusedOf's own questions, so a list it leaves out shows rather than reading as empty.
    const testsAsked = (tests: string): [string, string, string, string][] => {
      return unusedOfFiles([
        { path: 'src/main.ts', source: "import { live } from './live.ts'\nlive()", root: 'entry' },
        { path: 'src/live.ts', source: 'export const live = () => 1' },
        { path: 'src/dead.ts', source: 'export const dead = () => 2' },
        { path: 'src/all.test.ts', source: `import { live } from './live.ts'\nimport { dead } from './dead.ts'\n${tests}`, root: 'test' },
      ]).output.unused.map(({ key, onlyTests, sharedTests, unnamedTests }) => [key, onlyTests.join('\n'), sharedTests.join('\n'), unnamedTests.join('\n')])
    }

    it("names a test file whose top level calls the dead code itself, a group's dead-only test beside a live hook, and each of several dead-only tests", { meta: { steps: 18068 } }, () => {
      const tests = ["dead()\nit('t', () => live())", "describe('g', () => {\n  beforeEach(() => live())\n  it('d', () => dead())\n})", "describe('g', () => {\n  it('d', () => dead())\n  it('e', () => dead())\n})"]
      const dead = '["file","src/dead.ts"]'
      expect(tests.map(testsAsked)).toEqual([[[dead, '', 'src/all.test.ts', '']], [[dead, 'src/all.test.ts::g > d', '', '']], [[dead, 'src/all.test.ts::g > d\nsrc/all.test.ts::g > e', '', '']]])
    })

    it('names a test alone when only its own binding reads the dead code, and a group under remove only when every test inside it reaches the dead code alone', { meta: { steps: 39529, stepsReason: 'it graphs many files' } }, () => {
      const tests = [
        "it('t', () => { const v = dead(); return v })",
        "describe('g', () => {\n  dead()\n  it('x', () => 1)\n})",
        "describe('g', () => {\n  dead()\n  it('a', () => dead())\n  it('b', () => dead())\n})",
        "describe('g', () => {\n  dead()\n  it('a', () => [dead(), live()])\n  it('b', () => dead())\n})",
        "describe('g', () => {\n  dead()\n  it('a', () => dead())\n  it('b', () => [dead(), live()])\n})",
        "let x\nbeforeEach(() => {\n  x = dead()\n})\nit('t', () => [x, live()])",
      ]
      const dead = '["file","src/dead.ts"]'
      expect(tests.map(testsAsked)).toEqual([
        [[dead, 'src/all.test.ts::t', '', '']],
        [[dead, '', 'src/all.test.ts::g', '']],
        [[dead, 'src/all.test.ts::g > a\nsrc/all.test.ts::g > b\nsrc/all.test.ts::g', '', '']],
        [[dead, 'src/all.test.ts::g > b', 'src/all.test.ts::g > a\nsrc/all.test.ts::g', '']],
        [[dead, 'src/all.test.ts::g > a', 'src/all.test.ts::g > b\nsrc/all.test.ts::g', '']],
        [[dead, 'src/all.test.ts::beforeEach', 'src/all.test.ts::t\nsrc/all.test.ts', '']],
      ])
    })

    it("counts a test reading a module-level value of its file as reaching what that value's initializer runs", { meta: { steps: 5658 } }, () => {
      expect(testsAsked("const L = live()\nit('d', () => [dead(), L])")).toEqual([['["file","src/dead.ts"]', '', 'src/all.test.ts::d', '']])
    })

    it('names a hook or a describe body calling the code, under remove when it reaches only that code, else under drop', { meta: { steps: 8801 } }, () => {
      const tests = "beforeEach(() => { dead() })\ndescribe('group', () => {\n  dead()\n  live()\n  afterAll(() => [live(), dead()])\n  it('runs', () => live())\n})"
      expect(testsAsked(tests)).toEqual([['["file","src/dead.ts"]', 'src/all.test.ts::beforeEach', 'src/all.test.ts::group\nsrc/all.test.ts::group > afterAll', '']])
    })

    it('names a test whose function comes before a timeout argument', { meta: { steps: 4790 } }, () => {
      expect(testsAsked("it('t', () => dead(), 1000)")).toEqual([['["file","src/dead.ts"]', 'src/all.test.ts::t', '', '']])
    })

    it('lists a group under remove only when every test and hook inside it is too', { meta: { steps: 6386 } }, () => {
      const tests = "describe('g', () => {\n  dead()\n  it('both', () => [live(), dead()])\n})"
      expect(testsAsked(tests)).toEqual([['["file","src/dead.ts"]', '', 'src/all.test.ts::g > both\nsrc/all.test.ts::g', '']])
    })

    it('counts a test reading a value its describe body works out from live code as also reaching that code', { meta: { steps: 6415 } }, () => {
      const tests = "describe('g', () => {\n  const x = live()\n  it('t', () => [dead(), x])\n})"
      expect(testsAsked(tests)).toEqual([['["file","src/dead.ts"]', '', 'src/all.test.ts::g > t', '']])
    })

    it('numbers tests sharing a title as Vitest does, so each lands under one list', { meta: { steps: 6132 } }, () => {
      expect(testsAsked("it('runs', () => dead())\nit('runs', () => [live(), dead()])")).toEqual([['["file","src/dead.ts"]', 'src/all.test.ts::runs', 'src/all.test.ts::runs #2', '']])
    })

    it('numbers equal display labels from different suite paths', { meta: { steps: 7940 } }, () => {
      const tests = "describe('a > b', () => it('works', () => dead()))\ndescribe('a', () => describe('b', () => it('works', () => [live(), dead()])))"
      const [question] = testsAsked(tests)
      expect(question?.slice(1)).toEqual(['src/all.test.ts::a > b > works', 'src/all.test.ts::a > b > works #2', ''])
    })

    it('names a test written with a skip, only, todo or concurrent modifier, or with a named function as its body', { meta: { steps: 7654 } }, () => {
      const tests = "const check = () => dead()\nit.skip('skipped', () => dead())\ntest.only('only', () => dead())\nit.concurrent('concurrent', check)"
      expect(testsAsked(tests)).toEqual([['["file","src/dead.ts"]', 'src/all.test.ts::skipped\nsrc/all.test.ts::only\nsrc/all.test.ts::concurrent', '', '']])
    })

    it('says which file holds tests crush cannot name, as an `each` table, a computed title or a test inside `describe.each`', { meta: { steps: 9353 } }, () => {
      const tests = "it.each([1, 2])('runs %s', () => dead())\nfor (const n of [1]) it(`runs ${n}`, () => dead())\ndescribe.each([1])('group %s', () => { it('inner', () => dead()) })"
      expect(testsAsked(tests)).toEqual([['["file","src/dead.ts"]', '', '', 'src/all.test.ts']])
    })

    it('names a test file whose own top level reads test-only code, as a table of cases, beside each test reading the table', { meta: { steps: 6440 } }, () => {
      const { nodes } = reachOfFiles([
        { path: 'src/main.ts', source: "import { live } from './live.ts'\nlive()", root: 'entry' },
        { path: 'src/live.ts', source: 'export const live = () => 1' },
        { path: 'src/dead.ts', source: 'export const dead = () => 2' },
        { path: 'src/all.test.ts', source: "import { live } from './live.ts'\nimport { dead } from './dead.ts'\nconst every = [live, dead]\nit('runs every', () => every.map((run) => run()))", root: 'test' },
      ])
      const asked = nodes.filter(({ ask }) => ask !== 'none').map(({ key, onlyTests, sharedTests }) => [key, onlyTests, sharedTests])
      expect(asked).toEqual([['["file","src/dead.ts"]', '', 'src/all.test.ts::runs every\nsrc/all.test.ts']])
    })

    it('asks nothing of what a file in a fixtures folder declares, which a test reads as data, while asking of the same file elsewhere', { meta: { steps: 4436 } }, () => {
      const source = 'const add = (a, b) => a + b\nexport const run = () => 1'
      const asked = askedOf([
        { path: 'src/main.ts', source: 'export const run = () => 1', root: 'entry' },
        { path: 'src/rule/fixtures/good/unused.ts', source, root: 'entry' },
        { path: 'src/rule/unused.ts', source, root: 'entry' },
      ])
      expect(asked).toEqual(['remove binding src/rule/unused.ts add'])
    })

    it('asks nothing of an entry a test imports, which the entries reach as well', { meta: { steps: 2358 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: 'export const run = () => 1', root: 'entry' },
        { path: 'src/main.test.ts', source: "import { run } from './main.ts'\nit('runs', () => run())", root: 'test' },
      ])
      expect(asked).toEqual([])
    })

    it('never asks of code only tests reach while code outside the tests still names it', { meta: { steps: 3581 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import './lib.ts'", root: 'entry' },
        { path: 'src/lib.ts', source: "import { helper } from './helper.ts'\nexport const unused = () => helper()" },
        { path: 'src/helper.ts', source: 'export const helper = () => 1' },
        { path: 'src/helper.test.ts', source: "import { helper } from './helper.ts'\nhelper()", root: 'test' },
      ])
      expect(asked).toEqual(['remove export src/lib.ts unused'])
    })

    it('loads a URL only when it is built against `import.meta.url`', { meta: { steps: 2575 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "export const a = new URL('./a.ts', import.meta.url)\nexport const b = new URL('./b.ts', 'https://x.test')", root: 'entry' },
        { path: 'src/a.ts', source: '' },
        { path: 'src/b.ts', source: '' },
      ])
      expect(asked).toEqual(['remove file src/b.ts src/b.ts'])
    })

    it('reads module and CommonJS TypeScript through their JavaScript names', { meta: { steps: 3406 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { a } from './a.mjs'\nimport { b } from './b.cjs'\nexport const run = () => a + b", root: 'entry' },
        { path: 'src/a.mts', source: 'export const a = 1' },
        { path: 'src/b.cts', source: 'export const b = 1' },
      ])
      expect(asked).toEqual([])
    })

    it('reaches a class or enum imported as a value and read only as a type annotation', { meta: { steps: 3816 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { Box, Mode } from './lib.ts'\nexport const run = (box: Box, mode: Mode.On) => [box, mode]", root: 'entry' },
        { path: 'src/lib.ts', source: 'export class Box {}\nexport enum Mode { On }' },
      ])
      expect(asked).toEqual([])
    })

    it('reaches a namespace member read through a qualified type name', { meta: { steps: 2526 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import * as lib from './lib.ts'\nexport type T = typeof lib.a", root: 'entry' },
        { path: 'src/lib.ts', source: 'export const a = 1\nexport const b = 2' },
      ])
      expect(asked).toEqual(['remove export src/lib.ts b'])
    })

    it('never takes a destructured key for a binding of the same name', { meta: { steps: 2152 } }, () => {
      expect(askedOf([{ path: 'src/main.ts', source: 'export const run = ({ path: input }: { path: string }) => {\n  const path = input\n  return path\n}', root: 'entry' }])).toEqual([])
    })

    it('reaches every export through `export * as`, and passes a star on without its default', { meta: { steps: 4200 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { ns, b } from './index.ts'\nexport const run = () => [ns, b]", root: 'entry' },
        { path: 'src/index.ts', source: "export * as ns from './a.ts'\nexport * from './b.ts'" },
        { path: 'src/a.ts', source: 'export const a = 1' },
        { path: 'src/b.ts', source: 'export const b = 1\nexport default 2' },
      ])
      expect(asked).toEqual(['remove export src/b.ts default'])
    })

    it('reaches every export of a file a plain dynamic import loads', { meta: { steps: 2301 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "export const load = () => import('./late.ts')", root: 'entry' },
        { path: 'src/late.ts', source: 'export const a = 1\nexport const b = 2' },
      ])
      expect(asked).toEqual([])
    })

    it('reaches the file and the export an `import type` names, which compiling needs', { meta: { steps: 1850 } }, () => {
      const { edges } = reachOfFiles([
        { path: 'src/main.ts', source: "import type { Kind } from './lib.ts'\nexport type K = Kind", root: 'entry' },
        { path: 'src/lib.ts', source: 'export class Kind {}' },
      ])
      expect(edges.filter(({ fromKey }) => fromKey === '["file","src/main.ts"]').map(({ toKey }) => toKey)).toEqual(['["export","src/lib.ts","Kind"]', '["file","src/lib.ts"]', '["namespace","src/main.ts"]'])
    })

    it('asks to remove nothing another file still names, even unreached, so each question holds applied alone', { meta: { steps: 3590 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import './decide.ts'", root: 'entry' },
        { path: 'src/decide.ts', source: 'export const names = () => 1\nexport const run = () => names()\nrun()' },
        { path: 'src/decisions.ts', source: "export { names } from './decide.ts'" },
        { path: 'src/cfg.ts', source: "export { names } from './decisions.ts'" },
      ])
      expect(asked).toEqual(['unexport export src/decide.ts run', 'remove file src/cfg.ts src/cfg.ts'])
    })

    it('never asks to unexport what an unreached function of another file imports, nor to remove a binding an unreached function reads', { meta: { steps: 5274 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { getFiles } from './store.ts'\ngetFiles()", root: 'entry' },
        { path: 'src/store.ts', source: "import { hitOutput } from './schema.ts'\nconst helper = () => 1\nexport const getFiles = () => 1\nexport const getHits = () => [hitOutput, helper()]" },
        { path: 'src/schema.ts', source: 'export const hitInput = 1\nexport const hitOutput = hitInput' },
      ])
      expect(asked).toEqual(['remove export src/store.ts getHits', 'unexport export src/schema.ts hitInput'])
    })

    it('names a test file for a pattern a hook reads, which no one test owns', { meta: { steps: 3990 } }, () => {
      const { nodes } = reachOfFiles([
        { path: 'src/main.ts', source: "import { pattern } from './live.ts'\npattern.test('x')", root: 'entry' },
        { path: 'src/live.ts', source: 'export const pattern = /x/' },
        { path: 'src/all.test.ts', source: "import { pattern } from './live.ts'\nbeforeAll(() => pattern)\nit('t', () => 1)", root: 'test' },
      ])
      expect(nodes.filter(({ patternTests }) => patternTests).map(({ name, patternTests }) => [name, patternTests])).toEqual([['pattern', 'src/all.test.ts']])
    })

    it('writes each question as one row, imports joined by commas and tests by lines, a namespace as an export, and every node of an unparsed file as unparsed', { meta: { steps: 12316 } }, () => {
      const { nodes } = reachOfFiles([
        { path: 'src/main.ts', source: "import { live, pattern } from './live.ts'\nlive()\npattern.test('x')", root: 'entry' },
        { path: 'src/live.ts', source: "import { a, b } from './ab.ts'\nexport const live = () => 1\nexport const pattern = /x/\nexport const gone = () => [a, b]" },
        { path: 'src/ab.ts', source: 'export const a = 1\nexport const b = 2' },
        { path: 'src/dead.ts', source: 'export const dead = () => 2' },
        { path: 'src/bad.ts', source: 'export const =', root: 'entry' },
        { path: 'src/all.test.ts', source: "import { dead } from './dead.ts'\nimport { pattern } from './live.ts'\nit('one', () => dead())\nit('two', () => dead())\nit('p1', () => pattern)\nit('p2', () => pattern)", root: 'test' },
      ])
      const rows = nodes.filter(({ ask, patternTests, kind, file }) => ask !== 'none' || patternTests || (kind === 'export' && file === 'src/ab.ts') || file === 'src/bad.ts')
      expect(rows.map(({ kind, name, parsed, ask, alongside, onlyTests, sharedTests, unnamedTests, patternTests }) => [kind, name, parsed, ask, alongside, onlyTests, sharedTests, unnamedTests, patternTests])).toEqual([
        ['export', 'pattern', true, 'none', '', '', '', '', 'src/all.test.ts::p1\nsrc/all.test.ts::p2'],
        ['export', 'gone', true, 'remove', 'a, b', '', '', '', ''],
        ['export', 'a', true, 'none', '', '', '', '', ''],
        ['export', 'b', true, 'none', '', '', '', '', ''],
        ['export', '*', true, 'none', '', '', '', '', ''],
        ['file', 'src/dead.ts', true, 'tests', '', 'src/all.test.ts::one\nsrc/all.test.ts::two', '', '', ''],
        ['file', 'src/bad.ts', false, 'none', '', '', '', '', ''],
        ['export', '*', false, 'none', '', '', '', '', ''],
      ])
    })

    it('asks each rule its own question: an unreached file alone, never its code, and code only tests reach unless code outside the tests names it', { meta: { steps: 15948 } }, () => {
      const lib = [
        'export const live = () => 1',
        'export const pattern = /x/',
        'export const unread = /y/',
        'export const tested = () => 2',
        'export const heldByOrphan = () => 3',
        'export const heldInFile = () => 4',
        'const callsHeld = () => heldInFile()',
        'export const run = () => { const inner = 1 }',
        'const unreadFn = [() => 1]',
      ].join('\n')
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { live, pattern } from './lib.ts'\nlive()\npattern.test('x')", root: 'entry' },
        { path: 'src/lib.ts', source: lib },
        { path: 'src/helper.ts', source: 'export const help = () => 5' },
        { path: 'src/orphan.ts', source: "import { heldByOrphan } from './lib.ts'\nimport { help } from './helper.ts'\nconst x = 1\nexport const y = [x, heldByOrphan, help]" },
        { path: 'src/all.test.ts', source: "import { tested, pattern, heldByOrphan, heldInFile } from './lib.ts'\nimport { help } from './helper.ts'\nit('t', () => [tested(), pattern, heldByOrphan(), heldInFile(), help()])", root: 'test' },
      ])
      expect(asked).toEqual([
        'remove binding src/lib.ts callsHeld',
        'remove binding src/lib.ts unreadFn',
        'remove export src/lib.ts unread',
        'tests export src/lib.ts tested',
        'remove export src/lib.ts run',
        'remove file src/orphan.ts src/orphan.ts',
      ])
    })

    it('holds an export only tests read while code outside the tests names it, its namespace or its binding, or while the entries run its code', { meta: { steps: 15591 } }, () => {
      const lib = [
        'export const live = () => 1',
        'export const runByEntry = () => 2',
        'runByEntry()',
        'export const byName = () => 3',
        'export const byBinding = () => 5',
        'const holdsBinding = () => byBinding()',
        'export const onlyTests = () => 6',
        'export const unreadOutside = () => 7',
      ].join('\n')
      const tests = "import { runByEntry, byName, byBinding, onlyTests } from './lib.ts'\nimport { byNamespace } from './ns.ts'\nit('t', () => [runByEntry(), byName(), byNamespace(), byBinding(), onlyTests()])"
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { live } from './lib.ts'\nimport { nsLive } from './ns.ts'\nlive()\nnsLive()", root: 'entry' },
        { path: 'src/lib.ts', source: lib },
        { path: 'src/ns.ts', source: 'export const nsLive = () => 4\nexport const byNamespace = () => 4' },
        { path: 'src/orphan.ts', source: "import { byName } from './lib.ts'\nexport const y = byName" },
        { path: 'src/orphan2.ts', source: "import * as all from './ns.ts'\nexport const z = all" },
        { path: 'src/all.test.ts', source: tests, root: 'test' },
      ])
      expect(asked).toEqual(['remove binding src/lib.ts holdsBinding', 'tests export src/lib.ts onlyTests', 'remove export src/lib.ts unreadOutside', 'remove file src/orphan.ts src/orphan.ts', 'remove file src/orphan2.ts src/orphan2.ts'])
    })

    it('names a pattern by each test reading it, by its file for a reader crush cannot name, and never by a test not reading it', { meta: { steps: 6228 } }, () => {
      const { nodes } = reachOfFiles([
        { path: 'src/main.ts', source: "import { pattern } from './lib.ts'\npattern.test('x')", root: 'entry' },
        { path: 'src/lib.ts', source: 'export const pattern = /x/' },
        { path: 'src/a.test.ts', source: "import { pattern } from './lib.ts'\nit('reads', () => pattern)\nit('other', () => 1)", root: 'test' },
        { path: 'src/b.test.ts', source: "import { pattern } from './lib.ts'\nbeforeEach(() => pattern)\nit(title, () => pattern)", root: 'test' },
      ])
      expect(nodes.filter(({ patternTests }) => patternTests).map(({ name, patternTests }) => [name, patternTests])).toEqual([['pattern', 'src/a.test.ts::reads\nsrc/b.test.ts']])
    })

    it('names no test reading a pattern a test file exports, since the tests are the check', { meta: { steps: 3681 } }, () => {
      const { nodes } = reachOfFiles([
        { path: 'src/main.ts', source: 'export const x = 1', root: 'entry' },
        { path: 'src/a.test.ts', source: "export const pattern = /x/\nit('reads', () => pattern)", root: 'test' },
        { path: 'src/b.test.ts', source: "import { pattern } from './a.test.ts'\nit('reads too', () => pattern)", root: 'test' },
      ])
      expect(nodes.filter(({ patternTests }) => patternTests)).toEqual([])
    })

    it('walks a loop of stars passing a name on from outside it once, still asking of the name nothing reads', { meta: { steps: 3124 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { y } from './h.ts'\ny", root: 'entry' },
        { path: 'src/a.ts', source: "export * from './b.ts'\nexport * from './h.ts'" },
        { path: 'src/b.ts', source: "export * from './a.ts'" },
        { path: 'src/h.ts', source: 'export const x = 1\nexport const y = 2' },
      ])
      expect(asked).toEqual(['remove export src/h.ts x'])
    })

    it('walks a chain of stars longer than the call stack to the name it passes on', { meta: { steps: 1104251, stepsReason: 'a recursion survives thousands of levels, so only a longer chain shows the walk keeps a stack' } }, () => {
      // The parts are written by hand, since parsing thousands of files is the parser's work, not the walk's.
      const depth = 6000
      const partOf = (path: string, next: string | null, names: string[]): FileSymbols => {
        const file: SymbolNode = { key: fileKey(path), file: path, kind: 'file', name: path, line: 1, parsed: true }
        const exports = names.map((name): SymbolNode => ({ key: exportKey(path, name), file: path, kind: 'export', name, line: 1, bindings: [], isOwn: true }))
        return { path, nodes: [file, ...exports], edges: next ? [{ from: file.key, to: { specifier: next, name: null } }] : [], stars: next ? [next] : [], globs: [] }
      }
      const main: FileSymbols = { path: 'main.ts', nodes: [], edges: [{ from: fileKey('main.ts'), to: { specifier: 'b0.ts', name: 'y' } }], stars: [], globs: [] }
      main.nodes.push({ key: fileKey('main.ts'), file: 'main.ts', kind: 'file', name: 'main.ts', line: 1, parsed: true })
      main.edges.push({ from: fileKey('main.ts'), to: { specifier: 'b0.ts', name: null } })
      const barrels = Array.from({ length: depth }, (_, at) => partOf(`b${at}.ts`, `b${at + 1}.ts`, []))
      const roots = new Map([['main.ts', 'entry' as const]])
      const symbols = symbolGraphOf({ files: [main, ...barrels, partOf(`b${depth}.ts`, null, ['x', 'y'])], roots, resolve: (_from, specifier) => specifier })
      expect(unusedOf({ symbols, roots, runners: new Map() }).unused.map(({ key, ask }) => [key, ask])).toEqual([[exportKey(`b${depth}.ts`, 'x'), 'remove']])
    })

    it('holds a name an unreached file reads two barrels away, or re-exports by name', { meta: { steps: 7405 } }, () => {
      const shared = [
        { path: 'src/main.ts', source: "import { y } from './b0.ts'\ny", root: 'entry' as const },
        { path: 'src/b0.ts', source: "export * from './b1.ts'" },
        { path: 'src/b1.ts', source: "export * from './h.ts'" },
        { path: 'src/h.ts', source: 'export const x = 1\nexport const y = 2' },
      ]
      const throughTwo = askedOf([...shared, { path: 'src/orphan.ts', source: "import { x } from './b0.ts'\nconst z = x" }])
      const byName = askedOf([...shared, { path: 'src/again.ts', source: "export { x } from './b0.ts'" }])
      expect([throughTwo, byName]).toEqual([['remove file src/orphan.ts src/orphan.ts'], ['remove file src/again.ts src/again.ts']])
    })

    it('walks on past a name it reached twice to a reader still waiting', { meta: { steps: 5410 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { y } from './b0.ts'\ny", root: 'entry' },
        { path: 'src/b0.ts', source: "export * from './b1.ts'\nexport * from './b2.ts'\nexport * from './b3.ts'" },
        ...['b1', 'b2', 'b3'].map((barrel) => ({ path: `src/${barrel}.ts`, source: "export * from './h.ts'" })),
        { path: 'src/h.ts', source: 'export const x = 1\nexport const y = 2' },
        { path: 'src/orphan.ts', source: "import { x } from './b1.ts'\nexport const z = x" },
      ])
      expect(asked).toEqual(['remove file src/orphan.ts src/orphan.ts'])
    })

    it('holds code only tests reach while a file outside the tests names it, a test file naming it first', { meta: { steps: 4326 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: 'export const run = () => 1', root: 'entry' },
        { path: 'src/all.test.ts', source: "import { help } from './helper.ts'\nit('t', () => help())", root: 'test' },
        { path: 'src/helper.ts', source: 'export const help = () => 1' },
        { path: 'src/orphan.ts', source: "import { help } from './helper.ts'\nexport const z = help" },
      ])
      expect(asked).toEqual(['remove file src/orphan.ts src/orphan.ts'])
    })

    it('lists no tests with an unexport question, even in a file only tests reach', { meta: { steps: 4463 } }, () => {
      const { output } = unusedOfFiles([
        { path: 'src/main.ts', source: 'export const run = () => 1', root: 'entry' },
        { path: 'src/lib.ts', source: 'export const h = () => 1\nexport const g = () => h()' },
        { path: 'src/all.test.ts', source: "import { g } from './lib.ts'\nit('t', () => g())", root: 'test' },
      ])
      const lists = { alongside: [], onlyTests: [], sharedTests: [], unnamedTests: [] }
      expect(output.unused).toEqual([
        { ...lists, key: '["file","src/lib.ts"]', ask: 'tests', onlyTests: ['src/all.test.ts::t'] },
        { ...lists, key: '["export","src/lib.ts","h"]', ask: 'unexport' },
      ])
    })

    it('never counts a test file reading a test helper as reading the dead code that re-exports it', { meta: { steps: 6036 } }, () => {
      const { output } = unusedOfFiles([
        { path: 'src/main.ts', source: "import { live } from './lib.ts'\nlive", root: 'entry' },
        { path: 'src/lib.ts', source: "export { y } from './helper.testing.ts'\nexport const live = 1" },
        { path: 'src/helper.testing.ts', source: 'export const y = 1', root: 'test' },
        { path: 'src/a.test.ts', source: "import { y } from './lib.ts'\nit('t', () => y)", root: 'test' },
        { path: 'src/b.test.ts', source: "import { y } from './helper.testing.ts'\nconst table = [y]\nit('u', () => table)", root: 'test' },
      ])
      expect(output.unused).toEqual([{ key: '["export","src/lib.ts","y"]', ask: 'tests', alongside: [], onlyTests: ['src/a.test.ts::t'], sharedTests: [], unnamedTests: [] }])
    })

    it('asks nothing of any declaration of a name exported more than once, as TypeScript merges them', { meta: { steps: 9069 } }, () => {
      const merged = [
        'export namespace A {\n  export const x = 1\n}\nexport namespace A {\n  export const y = 2\n}',
        'export namespace A.B {\n  export const x = 1\n}\nexport namespace A.C {\n  export const y = 2\n}',
        'export class A {}\nexport namespace A {\n  export const y = 2\n}',
      ]
      const entry: File = { path: 'src/main.ts', source: "import { A } from './lib.ts'\nA", root: 'entry' }
      const asked = merged.map((source) => askedOf([entry, { path: 'src/lib.ts', source }]))
      expect(asked).toEqual([[], [], []])
    })

    it('asks of a merged name by every declaration under it: to unexport it when one is used in its file, and to remove it with every import when none is', { meta: { steps: 6053 } }, () => {
      const entry: File = { path: 'src/main.ts', source: "import './lib.ts'", root: 'entry' }
      const usedFirst = askedOf([entry, { path: 'src/lib.ts', source: 'export namespace A {\n  export const y = 1\n}\nexport class A {}\nA.y' }])
      const { output } = unusedOfFiles([entry, { path: 'src/lib.ts', source: "import { q } from './q.ts'\nexport class A {\n  m = q\n}\nexport namespace A {\n  export const y = 1\n}" }, { path: 'src/q.ts', source: 'export const q = 1' }])
      expect([usedFirst, output.unused.map(({ key, ask, alongside }) => [key, ask, alongside])]).toEqual([['unexport export src/lib.ts A'], [['["export","src/lib.ts","A"]', 'remove', ['q']]]])
    })

    it('lists with a merged name the import its declarations read between them', { meta: { steps: 3637 } }, () => {
      const { output } = unusedOfFiles([
        { path: 'src/main.ts', source: "import './lib.ts'", root: 'entry' },
        { path: 'src/lib.ts', source: "import { q } from './q.ts'\nexport class A {\n  m = q\n}\nexport namespace A {\n  export const y = q\n}" },
        { path: 'src/q.ts', source: 'export const q = 1' },
      ])
      expect(output.unused.map(({ key, ask, alongside }) => [key, ask, alongside])).toEqual([['["export","src/lib.ts","A"]', 'remove', ['q']]])
    })

    it('joins only top-level declarations of one name that TypeScript merges, a function with a namespace and an enum with an enum, never two names or nested ones', { meta: { steps: 13080 } }, () => {
      const libs = [
        "import { q } from './q.ts'\nfunction A() {\n  return q\n}\nnamespace A {\n  export const y = q\n}",
        "import { q } from './q.ts'\nenum E {\n  X = q,\n}\nenum E {\n  Y = q,\n}",
        "import { q } from './q.ts'\nclass A {\n  m = q\n}\nclass B {\n  m = q\n}",
        "import { q } from './q.ts'\nnamespace O {\n  class A {\n    m = q\n  }\n  namespace A {\n    export const y = q\n  }\n}",
      ]
      const entry: File = { path: 'src/main.ts', source: "import './lib.ts'", root: 'entry' }
      const q: File = { path: 'src/q.ts', source: 'export const q = 1' }
      const runs = libs.map((source) => unusedOfFiles([entry, { path: 'src/lib.ts', source }, q]).output.unused.map(({ key, alongside }) => [decodeReachKey(key)?.[2], alongside]))
      expect(runs).toEqual([
        [
          [27, ['q']],
          [55, ['q']],
        ],
        [
          [27, ['q']],
          [47, ['q']],
        ],
        [
          [27, []],
          [47, []],
        ],
        [[27, ['q']]],
      ])
    })

    it('reaches an enum declared in a function from a read there, never one of the same name at the top level', { meta: { steps: 6482 } }, () => {
      const inner = 'export const g = () => {\n  enum E {\n    A = 1,\n  }\n  return E.A\n}'
      const entry: File = { path: 'src/main.ts', source: "import { g } from './lib.ts'\ng()", root: 'entry' }
      const asked = [inner, `${inner}\nenum E {\n  B = 2,\n}`].map((source) => askedOf([entry, { path: 'src/lib.ts', source }]))
      expect(asked).toEqual([[], ['remove binding src/lib.ts E']])
    })

    it('reaches an enum declared in a switch case from a read there', { meta: { steps: 3292 } }, () => {
      const lib = 'export const g = () => {\n  switch (1) {\n    case 1:\n      enum E {\n        A = 1,\n      }\n      return E.A\n  }\n}'
      const entry: File = { path: 'src/main.ts', source: "import { g } from './lib.ts'\ng()", root: 'entry' }
      expect(askedOf([entry, { path: 'src/lib.ts', source: lib }])).toEqual([])
    })

    it('reaches an enum its own file reads by a member, which the scopes leave unresolved', { meta: { steps: 2452 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { v } from './lib.ts'\nv", root: 'entry' },
        { path: 'src/lib.ts', source: "enum Prefix {\n  In = '<--',\n}\nexport const v = Prefix.In" },
      ])
      expect(asked).toEqual([])
    })

    it('reaches a namespace its own file reads as a value, whole or by a member call', { meta: { steps: 6867 } }, () => {
      const asked = ['export const n = N', 'export const n = N.f()'].map((read) => {
        return askedOf([
          { path: 'src/main.ts', source: "import { n } from './lib.ts'\nn", root: 'entry' },
          { path: 'src/lib.ts', source: `namespace N {\n  export const y = 1\n  export function f() {\n    return y\n  }\n}\n${read}` },
        ])
      })
      expect(asked).toEqual([[], []])
    })

    it('never joins two function declarations of one name in separate blocks, which sit in no namespace', { meta: { steps: 3301 } }, () => {
      const { output } = unusedOfFiles([
        { path: 'src/main.ts', source: "import './lib.ts'", root: 'entry' },
        { path: 'src/lib.ts', source: "import { q } from './q.ts'\nif (c) {\n  function f() {\n    return q\n  }\n} else {\n  function f() {\n    return q\n  }\n}" },
        { path: 'src/q.ts', source: 'export const q = 1' },
      ])
      expect(output.unused.map(({ ask, alongside }) => [ask, alongside])).toEqual([
        ['remove', []],
        ['remove', []],
      ])
    })

    it('never joins two bindings of one name in separate blocks, which TypeScript does not merge', { meta: { steps: 2961 } }, () => {
      const { output } = unusedOfFiles([
        { path: 'src/main.ts', source: "import './lib.ts'", root: 'entry' },
        { path: 'src/lib.ts', source: "import { q } from './q.ts'\nif (c) {\n  const x = q\n} else {\n  const x = q\n}" },
        { path: 'src/q.ts', source: 'export const q = 1' },
      ])
      expect(output.unused.map(({ ask, alongside }) => [ask, alongside])).toEqual([
        ['remove', []],
        ['remove', []],
      ])
    })

    it('lists the shared import with each declaration of a merged name nothing exports', { meta: { steps: 3291 } }, () => {
      const { output } = unusedOfFiles([
        { path: 'src/main.ts', source: "import './lib.ts'", root: 'entry' },
        { path: 'src/lib.ts', source: "import { q } from './q.ts'\nclass A {\n  m = q\n}\nnamespace A {\n  export const y = q\n}" },
        { path: 'src/q.ts', source: 'export const q = 1' },
      ])
      expect(output.unused.map(({ ask, alongside }) => [ask, alongside])).toEqual([
        ['remove', ['q']],
        ['remove', ['q']],
      ])
    })

    it('asks nothing of an export whose namespace an unreached file reads whole', { meta: { steps: 3445 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { live } from './ns.ts'\nlive()", root: 'entry' },
        { path: 'src/ns.ts', source: 'export const live = () => 1\nexport const kept = 2' },
        { path: 'src/orphan.ts', source: "import * as all from './ns.ts'\nexport const z = all" },
      ])
      expect(asked).toEqual(['remove file src/orphan.ts src/orphan.ts'])
    })

    it('asks nothing of an unread export whose binding an unread function of its own file reads', { meta: { steps: 2977 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { live } from './lib.ts'\nlive()", root: 'entry' },
        { path: 'src/lib.ts', source: 'export const live = () => 1\nexport const a = 1\nconst f = () => a' },
      ])
      expect(asked).toEqual(['remove binding src/lib.ts f'])
    })

    it('asks each question with only its own lists: the imports going with a removal alone, and the tests going with code only tests reach', { meta: { steps: 28332 } }, () => {
      const lib = [
        "import { a, b, c } from './ab.ts'",
        'export const live = () => 1',
        'export const pattern = /x/',
        'export const ownPattern = /y/',
        'export const check = () => ownPattern.test(a)',
        'export const internal = () => b',
        'export const useInternal = () => internal()',
        'export const gone = () => c',
        "import { d } from './d.ts'",
        'const lonely = () => d',
        'export const ownPattern2 = /z/',
        'export const check2 = () => ownPattern2.test(a)',
        'export const onlyTested = () => 4',
        'export const alsoTested = () => 5',
      ].join('\n')
      const { symbols, output } = unusedOfFiles([
        { path: 'src/main.ts', source: "import { live, pattern, useInternal, check, check2 } from './lib.ts'\nlive()\npattern.test('x')\nuseInternal()\ncheck()\ncheck2()", root: 'entry' },
        { path: 'src/lib.ts', source: lib },
        { path: 'src/ab.ts', source: 'export const a = 1\nexport const b = 2\nexport const c = 3' },
        { path: 'src/dead.ts', source: 'export const dead = () => 2' },
        { path: 'src/a.test.ts', source: "import { dead } from './dead.ts'\nit(title, () => dead())", root: 'test' },
        { path: 'src/d.ts', source: 'export const d = 1' },
        { path: 'src/orphan.ts', source: "import { d } from './d.ts'\nexport const o = d" },
        { path: 'src/c.test.ts', source: "import { ownPattern2, onlyTested, alsoTested } from './lib.ts'\nit('p', () => ownPattern2)\nit('one', () => onlyTested())\nit('also', () => alsoTested())", root: 'test' },
        { path: 'src/b.test.ts', source: "import { dead } from './dead.ts'\nit.each([1])('t %i', () => dead())", root: 'test' },
      ])
      const asked = (key: string, ask: string, lists: Partial<Record<'alongside' | 'onlyTests' | 'unnamedTests', string[]>> = {}): object => ({ key, ask, alongside: [], onlyTests: [], sharedTests: [], unnamedTests: [], ...lists })
      const deadRow = reachOf(symbols, output).nodes.find(({ key }) => key === '["file","src/dead.ts"]')
      expect([output.unused, [...output.patternTests], deadRow?.unnamedTests]).toEqual([
        [
          asked('["binding","src/lib.ts",302]', 'remove', { alongside: ['d'] }),
          asked('["export","src/lib.ts","ownPattern"]', 'test'),
          asked('["export","src/lib.ts","internal"]', 'unexport'),
          asked('["export","src/lib.ts","gone"]', 'remove', { alongside: ['c'] }),
          asked('["export","src/lib.ts","onlyTested"]', 'tests', { onlyTests: ['src/c.test.ts::one'] }),
          asked('["export","src/lib.ts","alsoTested"]', 'tests', { onlyTests: ['src/c.test.ts::also'] }),
          asked('["file","src/dead.ts"]', 'tests', { unnamedTests: ['src/a.test.ts', 'src/b.test.ts'] }),
          asked('["file","src/orphan.ts"]', 'remove'),
        ],
        [['["export","src/lib.ts","ownPattern2"]', ['src/c.test.ts::p']]],
        'src/a.test.ts\nsrc/b.test.ts',
      ])
    })

    it('reaches a namespace member through its namespace, and a destructured export through its name', { meta: { steps: 4280 } }, () => {
      const asked = askedOf([
        { path: 'src/main.ts', source: "import { util, first } from './lib.ts'\nutil.join()\nfirst", root: 'entry' },
        { path: 'src/lib.ts', source: 'export namespace util {\n  export function join() {}\n}\nexport const [first] = [1]\nexport const [unread] = [2]' },
      ])
      expect(asked).toEqual(['remove export src/lib.ts unread'])
    })

    it('asks nothing of a declaration marked declare or inside one, which only describes a value made elsewhere', { meta: { steps: 1553 } }, () => {
      const source = 'export declare namespace Experimental {\n  const flag: boolean\n}\ndeclare const a: number\ndeclare function f(): void'
      expect(askedOf([{ path: 'src/main.ts', source, root: 'entry' }])).toEqual([])
    })

    it('names the imports a removal leaves unread, so removing them together compiles', { meta: { steps: 4970 } }, () => {
      const { nodes } = reachOfFiles([
        { path: 'src/main.ts', source: "import { getFiles } from './store.ts'\ngetFiles()", root: 'entry' },
        { path: 'src/store.ts', source: "import { hitOutput, shared } from './schema.ts'\nexport const getFiles = () => shared\nexport const getHits = (): typeof hitOutput => hitOutput" },
        { path: 'src/schema.ts', source: 'export const hitOutput = 1\nexport const shared = 2' },
      ])
      expect(nodes.filter(({ ask }) => ask !== 'none').map(({ name, alongside }) => [name, alongside])).toEqual([['getHits', 'hitOutput']])
    })
  },
)
