import { encodeReachKey } from '../graph/symbols/keys.ts'
import { unitFieldsOf } from '../record/record.operations.ts'
import { reachedFrom } from '../graph/symbols/symbols.ts'

// Matches an edges folder, which Explore excludes from search.
export const edgesPathPattern = /(^|\/)edges\//

// The whole-project graph as explore walks it: each node's successors, and the file each node sits in.
type Graph = { out: ReadonlyMap<string, Iterable<string>>; fileOf: ReadonlyMap<string, string> }

export const graphOf = ({ nodes, edges }: { nodes: readonly { key: string; file: string }[]; edges: readonly { fromKey: string; toKey: string }[] }): Graph => ({
  out: new Map([...Map.groupBy(edges, ({ fromKey }) => fromKey)].map(([from, each]) => [from, each.map(({ toKey }) => toKey)])),
  fileOf: new Map(nodes.map(({ key, file }) => [key, file])),
})

type ExplorableInput = Graph & { keys: readonly string[]; paths: ReadonlySet<string> | null }

// One export explore may call, with every file its calls reach, its own first.
type Reaching = { key: string; files: string[] }

// The exports and test-declared properties explore may call, by the whole-project graph: none whose calls reach an edges file, and for a related explore only those that sit in a given path or reach one.
export const explorableOf = ({ keys, out, fileOf, paths }: ExplorableInput): Reaching[] => {
  return keys.flatMap((key) => {
    const [path, name] = unitFieldsOf(key)
    const files = [...new Set([path, ...[...reachedFrom(out, [encodeReachKey(['export', path, name])])].flatMap((node) => fileOf.get(node) ?? [])])]
    if (files.some((file) => edgesPathPattern.test(file))) return []
    if (paths && !files.some((file) => paths.has(file))) return []
    return [{ key, files }]
  })
}

// Why explore explored no target: each export it left out and the reason, so a run that tried nothing says so rather than reading as one that found nothing.
type UnexploredInput = { unreplayable: readonly string[]; unexplorable: readonly string[]; stopped: readonly { key: string; reason: string }[]; unsearched: readonly string[] }

// Each export explore left out, with why, as the report lists them.
export const skippedOf = ({ unreplayable, unexplorable, stopped, unsearched }: UnexploredInput): string[] => [
  ...unreplayable.map((key) => `${key}: a call passed an argument the record could not keep`),
  ...unexplorable.map((key) => `${key}: its calls reach an edges file, or no path the related explore names`),
  ...stopped.map(({ key, reason }) => `${key}: ${reason}`),
  ...unsearched.map((key) => `${key}: the cap left it no call`),
]

export const unexploredOf = (skipped: UnexploredInput): string => {
  const reasons = skippedOf(skipped)
  return reasons.length ? `explore explored no target:\n${reasons.join('\n')}` : 'explore explored no target: the tests called no export'
}
