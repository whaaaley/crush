import { matchesGlob } from 'node:path'
import type { SymbolExportNode, SymbolNode, FileSymbols, Target } from './file.ts'
import { exportKey, fileKey, namespaceKey } from './keys.ts'
import { normalized } from './resolve.operations.ts'
import { itemAt } from '../../utils/lookup.ts'

// The project's dependency graph: each node, and the nodes each one leads to.
export type SymbolGraph = { nodes: ReadonlyMap<string, SymbolNode>; edges: ReadonlyMap<string, ReadonlySet<string>> }

// Every file's part of the graph, the files the graph starts from, an entry or a test, and how one file's specifier names another.
export type SymbolGraphInput = { files: FileSymbols[]; roots: ReadonlyMap<string, 'entry' | 'test'>; resolve: (from: string, specifier: string) => string | null }

// Every node the edges lead to from the starts, the starts included.
export const reachedFrom = (edges: ReadonlyMap<string, Iterable<string>>, starts: string[], canEnter?: (key: string) => boolean): Set<string> => {
  const seen = new Set(starts)
  const queue = [...starts]
  for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
    for (const next of edges.get(key) ?? []) {
      if (seen.has(next) || canEnter?.(next) === false) continue
      seen.add(next)
      queue.push(next)
    }
  }

  return seen
}

// The whole project's graph joined from every file's part.
// A file's namespace stands for all of its exports, and an entry's every export is reached, since the runtime calls it.
export const symbolGraphOf = ({ files, roots, resolve }: SymbolGraphInput): SymbolGraph => {
  const byPath = new Map(files.map((file) => [file.path, file]))
  const nodes = new Map<string, SymbolNode>()
  const edges = new Map<string, Set<string>>()
  const edge = (from: string, to: string): void => {
    const out = edges.get(from) ?? new Set()
    edges.set(from, out.add(to))
  }
  // An import resolving to no file of the project leads to no node, and the edge goes with the others leading nowhere.
  const keyOf = (from: string, to: Target): string => {
    if ('key' in to) return to.key
    const file = resolve(from, to.specifier) ?? ''
    if ('namespace' in to) return namespaceKey(file)
    return to.name === null ? fileKey(file) : exportKey(file, to.name)
  }

  for (const file of files) {
    for (const node of file.nodes) nodes.set(node.key, node)
    const namespace = namespaceKey(file.path)
    nodes.set(namespace, { key: namespace, file: file.path, kind: 'namespace', name: '*', line: 1 })
    for (const { from, to } of file.edges) edge(from, keyOf(file.path, to))

    const folder = file.path.split('/').slice(0, -1).join('/')
    for (const { from, patterns } of file.globs) {
      // A glob starting with `/` is read from the root, any other from the file's folder, root-level files included.
      // A negated pattern read as one to include matches no path, so only the excluded list sets it apart.
      const fromRoot = (pattern: string): string | null => normalized(pattern.startsWith('/') ? pattern : `${folder}/${pattern}`)
      // A pattern climbing out of the project matches no file of it.
      const globsOf = (list: string[]): string[] => list.map(fromRoot).filter((glob) => glob !== null)
      const included = globsOf(patterns)
      const excluded = globsOf(patterns.filter((pattern) => pattern.startsWith('!')).map((pattern) => pattern.slice(1)))
      for (const path of byPath.keys()) {
        const matches = (glob: string): boolean => matchesGlob(path, glob)
        if (!included.some(matches) || excluded.some(matches)) continue
        edge(from, fileKey(path))
        edge(from, namespaceKey(path))
      }
    }

    if (roots.get(file.path) === 'entry') edge(fileKey(file.path), namespace)
  }

  // A file's own export names, before any star passes others on.
  const ownNamesOf = (file: FileSymbols): string[] => file.nodes.flatMap((node) => (node.kind === 'export' ? [node.name] : []))
  // A file's namespace reaches every export it has, its own and those its stars pass on, each file's names found once.
  // A star of a module outside the project passes nothing on.
  // Each file's names are its own and every name but the default of each file its stars reach at any depth.
  // Files whose stars reach each other share the names passed on to them, so each loop and each file is worked out once, in Tarjan's order, which finishes a group only after every group it reaches.
  // The walk keeps its own stack, so a chain of barrels longer than the call stack is walked whole.
  const indexOfPath = new Map(files.map((file, at) => [file.path, at]))
  const starsAt = files.map(({ path, stars }) => stars.flatMap((star) => indexOfPath.get(resolve(path, star) ?? '') ?? []))
  const passedOwnOf = (at: number): string[] => ownNamesOf(itemAt(files, at)).filter((name) => name !== 'default')
  // A file's index is set when the walk enters it, its group once its group is finished, and only the index is read before it is set.
  const indexOf: (number | undefined)[] = []
  const lowOf: number[] = []
  const groupOf: number[] = []
  const isOpen: boolean[] = []
  // A group passes on every name but the default its members own and every group its stars reach carries, each member's own names already being its names.
  const carried: Set<string>[] = []
  const open: number[] = []
  let counter = 0
  const enter = (at: number, work: { at: number; next: number }[]): void => {
    indexOf[at] = counter
    lowOf[at] = counter
    counter += 1
    open.push(at)
    isOpen[at] = true
    work.push({ at, next: 0 })
  }
  for (const [root] of files.entries()) {
    if (indexOf[root] !== undefined) continue
    const work: { at: number; next: number }[] = []
    enter(root, work)
    for (let top = work.at(-1); top; top = work.at(-1)) {
      const stars = itemAt(starsAt, top.at)
      if (top.next < stars.length) {
        const star = itemAt(stars, top.next)
        top.next += 1
        const starIndex = indexOf[star]
        if (starIndex === undefined) enter(star, work)
        else if (itemAt(isOpen, star)) lowOf[top.at] = Math.min(itemAt(lowOf, top.at), starIndex)
        continue
      }

      work.pop()
      const parent = work.at(-1)
      if (parent) lowOf[parent.at] = Math.min(itemAt(lowOf, parent.at), itemAt(lowOf, top.at))
      if (itemAt(lowOf, top.at) !== indexOf[top.at]) continue
      const group = carried.length
      const members = open.splice(open.lastIndexOf(top.at))
      const passed = new Set(members.flatMap(passedOwnOf))
      for (const member of members) {
        isOpen[member] = false
        groupOf[member] = group
      }

      for (const member of members) for (const star of itemAt(starsAt, member)) if (itemAt(groupOf, star) !== group) for (const name of itemAt(carried, itemAt(groupOf, star))) passed.add(name)
      carried.push(passed)
    }
  }

  const namesAt = files.map((file, at) => new Set([...ownNamesOf(file), ...itemAt(carried, itemAt(groupOf, at))]))
  for (const [at, file] of files.entries()) {
    const { path } = file
    const own = new Set(ownNamesOf(file))
    for (const name of itemAt(namesAt, at)) {
      const key = exportKey(path, name)
      if (!nodes.has(key)) {
        const passed: SymbolExportNode = { key, file: path, kind: 'export', name, line: 1, bindings: [], isOwn: false }
        nodes.set(key, passed)
      }
      edge(namespaceKey(path), key)
      if (own.has(name)) continue
      // A name leads only into the files its stars reach that hold it, since an edge to a file lacking it would lead to no node.
      for (const star of itemAt(starsAt, at)) if (itemAt(namesAt, star).has(name)) edge(key, exportKey(itemAt(files, star).path, name))
    }
  }

  // An edge into a node the graph never made, as a name a module does not export or a file outside the project, leads nowhere.
  for (const out of edges.values()) for (const to of out) if (!nodes.has(to)) out.delete(to)

  return { nodes, edges }
}
