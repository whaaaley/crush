import { isAbsolute, join, relative } from 'node:path'
import { referencesOf } from '../../graph/cfg/paths.ts'
import type { CrushError } from '../../utils/errors.ts'
import type { Safe } from '../../utils/safe.ts'
import { symbolGraphOf } from '../../graph/symbols/symbols.ts'
import { type FileSymbols, fileSymbolsOf, type FileSymbolsInput, fileTreeOf, fileWalkOf } from '../../graph/symbols/file.ts'
import { type Runners, runnersOf } from '../../graph/unused/tests.ts'
import { type Reach, reachChangesOf, reachOf, unusedOf } from '../../graph/unused/unused.ts'
import { getReachEdges, getReachNodes, setReachChanges } from '../../record/edges/reach.db.ts'
import { type MeasureWrite, type Record, writeDirectly } from '../../record/edges/record.db.ts'
import { hashOf } from '../../record/record.operations.ts'
import { parse } from '../../utils/ast.ts'
import { entryAt } from '../../utils/lookup.ts'
import { pathsIn, resolveEntryPaths } from './judge.fs.ts'

// Matches a file the graph reads: TypeScript of the project's own, module and CommonJS flavours included, never a declaration file.
export const projectFilePattern = /^(?!.*\.d\.[cm]?ts$).*\.[cm]?tsx?$/

// Matches a test file the graph starts from, a type test, which Vitest checks without running, and a `.testing.ts` helper only tests import included.
export const testRootPattern = /\.(test|spec|test-d|spec-d|testing)\.[cm]?tsx?$/

// Matches a tool's config file, as `vite.config.ts`, which the tool loads by its name.
export const configFilePattern = /(^|\/)[^/]+\.config\.[cm]?tsx?$/

// Matches a component file of a framework whose script the graph cannot read, which may import the project's TypeScript.
export const componentFilePattern = /\.(vue|svelte|astro)$/

// Matches a fixed specifier a component's script imports, statically or dynamically.
export const componentImportPattern = /(?:\bfrom\s*|\bimport\s*\(?\s*)(['"])([^'"]+)\1/g

// Matches the start of a query or fragment on an ID returned by Vite.
export const resolvedIdSuffixPattern = /[?#]/

// The files the graph reads, the components it reads for imports alone, and the test files among the sources, as Vitest names them.
type Walked = { sources: string[]; components: string[]; tests: ReadonlySet<string> }

// Matches a JSX or TSX file, which crush reads only when a project asks it to.
export const jsxFilePattern = /\.[jt]sx$/

export const reachPathsOf = (root: string, jsx: boolean, tests: ReadonlySet<string>): Walked => {
  const into = { sources: Array.of<string>(), components: Array.of<string>() }
  for (const path of pathsIn(root, root, () => true)) {
    if (tests.has(path)) into.sources.push(path)
    else if (!jsx && jsxFilePattern.test(path)) into.components.push(path)
    else if (projectFilePattern.test(path)) into.sources.push(path)
    else if (componentFilePattern.test(path)) into.components.push(path)
  }
  return { sources: [...new Set([...into.sources, ...tests])], components: into.components, tests }
}

// One file as the plan read it: its part of the graph, and for a test file the tests it runs.
export type FileRead = { symbols: FileSymbols; runners: Runners | null }

export type ReachCache = { facts: Map<string, { hash: string; read: FileRead }>; last: Reach | null }

export const reachCacheOf = (): ReachCache => ({ facts: new Map(), last: null })

// What the plan step already scanned of each planned source.
export type ReachScan = NonNullable<FileSymbolsInput['scan']>
export type Scanned = ReadonlyMap<string, ReachScan>

export type ResolveImport = (id: string, importer: string) => Promise<{ id: string } | null>

// Keeps Vite's results for one project until a watched input changes.
export const cachedImportsOf = (resolveImport: ResolveImport): { resolve: ResolveImport; clear: () => void } => {
  const imports = new Map<string, ReturnType<ResolveImport>>()
  return {
    resolve: (id, importer): ReturnType<ResolveImport> => {
      const key = `${importer}\0${id}`
      const found = imports.get(key)
      if (found) return found
      const resolved = resolveImport(id, importer)
      imports.set(key, resolved)
      return resolved
    },
    clear: (): void => imports.clear(),
  }
}

type ProjectResolver = { scanned: Scanned; facts: FileRead[]; fromComponents: string[]; resolve: (from: string, specifier: string) => string | null; basis: string }
type ProjectResolverInput = { root: string; paths: Walked; texts: ReadonlyMap<string, string>; hashes: ReadonlyMap<string, string>; resolveImport: ResolveImport; cache: ReachCache; scanned: Scanned }

type FactsInInput = { paths: Walked; texts: ReadonlyMap<string, string>; hashes: ReadonlyMap<string, string>; scanned: Scanned; cache: ReachCache }

const factsIn = ({ paths, texts, hashes, scanned, cache }: FactsInInput): Safe<{ facts: FileRead[]; scanned: Scanned }, CrushError> => {
  const { sources, tests } = paths
  const scans = new Map(scanned)
  const facts: FileRead[] = []
  for (const path of sources) {
    const source = entryAt(texts, path, 'the planning source')
    const hash = entryAt(hashes, path, 'the planning source hash')
    const kept = cache.facts.get(path)
    if (kept?.hash === hash) {
      facts.push(kept.read)
      continue
    }

    const scanOf = (): Safe<FileSymbolsInput['scan'], CrushError> => {
      const { data: parsed } = parse(source, path)
      // A file that fails to parse is still a node of the graph, with no scan.
      if (!parsed) return { data: null, error: null }
      const { walked, listener } = fileWalkOf(path)
      const { data: references, error } = referencesOf(parsed, [listener])
      return error ? { data: null, error } : { data: { parsed, ...references, walked }, error: null }
    }
    const held = scanned.get(path)
    const { data: scan, error } = held ? { data: held, error: null } : scanOf()
    if (error) return { data: null, error }
    if (scan) scans.set(path, scan)
    const tree = scan && fileTreeOf(path, scan)
    const made = { symbols: fileSymbolsOf(path, source, tree), runners: tests.has(path) ? runnersOf(path, tree) : null }
    cache.facts.set(path, { hash, read: made })
    facts.push(made)
  }

  return { data: { facts, scanned: scans }, error: null }
}

// Vite resolves each distinct import before the synchronous graph and fork passes read it.
export const projectResolverOf = async ({ root, paths, texts, hashes, resolveImport, cache, scanned }: ProjectResolverInput): Promise<Safe<ProjectResolver, CrushError>> => {
  const sources = new Set(paths.sources)
  const { data: found, error } = factsIn({ paths, texts, hashes, scanned, cache })
  if (error) return { data: null, error }
  const { facts, scanned: scans } = found
  const components = paths.components.map((path) => ({
    path,
    specs: [...entryAt(texts, path, 'the planning component').matchAll(componentImportPattern)].flatMap(([, , specifier]) => specifier ?? []),
  }))
  const imports = [...facts.map(({ symbols }) => ({ path: symbols.path, specs: [...symbols.stars, ...symbols.edges.flatMap(({ to }) => ('specifier' in to ? [to.specifier] : []))] })), ...components]
  const resolved = new Map(
    await Promise.all(
      imports.flatMap(({ path, specs }) => {
        return [...new Set(specs)].map(async (specifier) => {
          const result = await resolveImport(specifier, join(root, path))
          const id = result?.id.split(resolvedIdSuffixPattern, 1)[0]
          const local = id && isAbsolute(id) ? relative(root, id).replaceAll('\\', '/') : null
          return [`${path}\0${specifier}`, local && sources.has(local) ? local : null] as const
        })
      }),
    ),
  )
  const resolve = (from: string, specifier: string): string | null => resolved.get(`${from}\0${specifier}`) ?? null
  const fromComponents = components.flatMap(({ path, specs }) => specs.flatMap((specifier) => resolve(path, specifier) ?? []))
  return { data: { facts, scanned: scans, fromComponents, resolve, basis: hashOf(JSON.stringify([...resolved])) }, error: null }
}

export type ReachedInput = { root: string; record: Record; entries: string[]; resolver: ProjectResolver; cache: ReachCache; testFiles: ReadonlySet<string>; write?: MeasureWrite }

export const setReached = ({ root, record, entries, resolver, cache, testFiles, write = writeDirectly }: ReachedInput): void => {
  const { facts, resolve, fromComponents } = resolver
  const entryFiles = new Set([...resolveEntryPaths(root, entries), ...fromComponents])
  const roots = new Map<string, 'entry' | 'test'>()
  for (const path of facts.map(({ symbols }) => symbols.path)) {
    if (testFiles.has(path)) roots.set(path, 'test')
    else if (entryFiles.has(path) || configFilePattern.test(path)) roots.set(path, 'entry')
  }

  const symbols = symbolGraphOf({ files: facts.map((read) => read.symbols), roots, resolve })
  const runners = new Map(facts.flatMap((read) => (read.runners && roots.get(read.symbols.path) === 'test' ? [[read.symbols.path, read.runners] as const] : [])))
  const reach = reachOf(symbols, unusedOf({ symbols, roots, runners }))
  const changes = reachChangesOf(cache.last ?? { nodes: getReachNodes(record), edges: getReachEdges(record) }, reach)
  write(() => setReachChanges(record, changes))
  cache.last = reach
}
