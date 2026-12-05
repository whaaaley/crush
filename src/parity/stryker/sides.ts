import { readCorpusSource } from '../edges/corpus.fs.ts'
import { join, relative } from 'node:path'
import { resolverOf } from '../../graph/symbols/resolve.operations.ts'
import { Instrumenter } from '@stryker-mutator/instrumenter'
import { type Context, mutationsOf, type Project } from '../../mutators/mutator.ts'
import { entryAt, type Node, type Parsed, type Visit } from '../../utils/ast.ts'
import type { CrushError } from '../../utils/errors.ts'
import type { Safe } from '../../utils/safe.ts'
import type { Ports } from './edges/ports.ts'
import type { Side, Site } from './intended.ts'
import type { Edit, Mutant } from './normalize.ts'

// StrykerJS's mutators crush ports, each port named exactly as its StrykerJS mutator, so a name maps to itself; StrykerJS's CallExpression has no port.
export const portNames: ReadonlySet<string> = new Set([
  'ArithmeticOperator',
  'ArrayDeclaration',
  'ArrowFunction',
  'AssignmentOperator',
  'BlockStatement',
  'BooleanLiteral',
  'ConditionalExpression',
  'EqualityOperator',
  'LogicalOperator',
  'MethodExpression',
  'ObjectLiteral',
  'OptionalChaining',
  'Regex',
  'StringLiteral',
  'UnaryOperator',
  'UpdateOperator',
])

type Logger = ConstructorParameters<typeof Instrumenter>[0]

const quiet = (): void => {}
const off = (): boolean => false
const logger: Logger = {
  isTraceEnabled: off,
  isDebugEnabled: off,
  isInfoEnabled: off,
  isWarnEnabled: off,
  isErrorEnabled: off,
  isFatalEnabled: off,
  trace: quiet,
  debug: quiet,
  info: quiet,
  warn: quiet,
  error: quiet,
  fatal: quiet,
}

const instrumenter = new Instrumenter(logger)

const options = { plugins: null, excludedMutations: [], ignorers: [], noHeader: true }

type Position = { line: number; column: number }

// The offset of each line's first character, which a 0-based line and column resolve against.
const lineStartsOf = (source: string): number[] => {
  const starts = [0]
  for (let at = source.indexOf('\n'); at !== -1; at = source.indexOf('\n', at + 1)) starts.push(at + 1)
  return starts
}

type SourceInput = { source: string; path: string }

// StrykerJS's mutants of a file from its instrumenter alone, which collects every mutant without running a test, kept to the ported mutators.
export const strykerMutants = async ({ source, path }: SourceInput): Promise<Mutant[]> => {
  const { mutants } = await instrumenter.instrument([{ name: path, content: source, mutate: true }], options)
  const starts = lineStartsOf(source)
  const offsetOf = ({ line, column }: Position): number => (starts[line] ?? source.length) + column
  return mutants.filter((mutant) => portNames.has(mutant.mutatorName)).map((mutant) => ({ mutator: mutant.mutatorName, start: offsetOf(mutant.location.start), end: offsetOf(mutant.location.end), replacement: mutant.replacement }))
}

type Span = { start: number; end: number }

// What crush's walk visits for a file: the ports, its tree, the context its mutators read beside each visit, whether each node's span sits inside a function, every function's span, each statement StrykerJS reprints whole, each expression-bodied arrow's body span, and each optional chain's span.
export type Scan = { ports: Ports; program: Node; around: Omit<Context, keyof Visit>; spans: Map<string, boolean>; functions: Span[]; reprinted: Map<string, Node>; arrows: Map<string, string>; chains: Set<string> }

const functionTypes: ReadonlySet<string> = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

export const spanKey = ({ start, end }: Span): string => `${start}:${end}`

// Programs parsed for import closures, kept for the files a folder's walk is near, as siblings import one another.
// A program is kept by the text it was read from, so a file rewritten at the same path is parsed again.
// A resolved file that disappears before its read is kept by path alone, so its other importers do not retry it.
const parsedFiles = new Map<string, Parsed['program'] | null>()
const parsedLimit = 256

const keep = (key: string, program: Parsed['program'] | null): Parsed['program'] | null => {
  if (parsedFiles.size >= parsedLimit) parsedFiles.clear()
  parsedFiles.set(key, program)
  return program
}

const programAt = ({ parse }: Ports, path: string): Parsed['program'] | null => {
  if (parsedFiles.has(path)) return null
  const { data: text, error: readError } = readCorpusSource(path)
  if (readError) return keep(path, null)
  const key = `${path}\n${text}`
  const kept = parsedFiles.get(key)
  if (kept !== undefined) return kept
  return keep(key, parse(text, path).data?.program ?? null)
}

type ResolveImport = ReturnType<typeof resolverOf>

// Resolves relative imports against the files selected for the Stryker corpus.
export const corpusImportResolverOf = (root: string, files: readonly string[]): ResolveImport => {
  const fromRoot = (path: string): string => relative(root, path).split('\\').join('/')
  const resolve = resolverOf(new Set(files.map(fromRoot)))
  return (from, specifier) => {
    const path = resolve(fromRoot(from), specifier)
    return path === null ? null : join(root, path)
  }
}

// The file and every file it reaches through imports and re-exports, the programs crush's string port follows a callee into.
const projectOf = (ports: Ports, path: string, program: Parsed['program'], resolveImport: ResolveImport): Project => {
  const project = new Map([[path, program]])
  const waiting = [path]
  for (let from = waiting.pop(); from !== undefined; from = waiting.pop()) {
    for (const item of entryAt(project, from, 'a project file').body) {
      const target = item.type === 'ImportDeclaration' || item.type === 'ExportNamedDeclaration' || item.type === 'ExportAllDeclaration' ? item.source?.value : undefined
      if (!target) continue
      const resolved = resolveImport(from, target)
      if (resolved === null || project.has(resolved)) continue
      const found = programAt(ports, resolved)
      if (!found) continue
      project.set(resolved, found)
      waiting.push(resolved)
    }
  }

  return project
}

type ScanInput = SourceInput & { ports: Ports; resolveImport: ResolveImport }

export const scanOf = ({ source, path, ports, resolveImport }: ScanInput): Safe<Scan, CrushError> => {
  const { data: parsed, error } = ports.parse(source, path)
  if (error) return { data: null, error }
  const { program } = parsed
  const { data: paths, error: broken } = ports.pathsOf(parsed)
  if (broken) return { data: null, error: broken }
  const around = { source, comments: parsed.comments, path, project: projectOf(ports, path, program, resolveImport), bindings: ports.bindingsOf(paths) }
  const spans = new Map<string, boolean>()
  const functions: Span[] = []
  const reprinted = new Map<string, Node>()
  const arrows = new Map<string, string>()
  const chains = new Set<string>()
  ports.walk(program, ({ node, inFunction }) => {
    const key = spanKey(node)
    spans.set(key, (spans.get(key) ?? false) || inFunction)
    if (functionTypes.has(node.type)) functions.push({ start: node.start, end: node.end })
    if (node.type === 'ForStatement' || node.type === 'SwitchCase') reprinted.set(key, node)
    if (node.type === 'ArrowFunctionExpression' && node.expression) arrows.set(key, spanKey(node.body))
    if (node.type === 'ChainExpression') chains.add(key)
  })
  return { data: { ports, program, around, spans, functions, reprinted, arrows, chains }, error: null }
}

// StrykerJS writes a testless `for` or an emptied case as the whole statement reprinted by Babel, whose printing of the body can differ from the source.
// Its mutant is narrowed to the one change it makes, `false` inserted as the test or the case's statements removed, so only that change is compared.
export const narrowed = ({ reprinted }: Scan, source: string, mutant: Mutant): Mutant => {
  const node = reprinted.get(spanKey(mutant))
  if (mutant.mutator !== 'ConditionalExpression' || !node) return mutant
  if (node.type === 'ForStatement' && !node.test) {
    const at = source.indexOf(';', node.init ? node.init.end : node.start) + 1
    return { ...mutant, start: at, end: at, replacement: 'false' }
  }

  if (node.type !== 'SwitchCase') return mutant
  const last = node.consequent.at(-1)
  if (!last) return mutant
  const start = source.indexOf(':', node.test ? node.test.end : node.start) + 1
  return { ...mutant, start, end: last.end, replacement: '' }
}

// Crush's mutants of a file from its ported mutators, visited the way its scan visits them, inside functions only.
export const crushMutants = ({ ports, program, around }: Scan): Mutant[] => {
  const found: Mutant[] = []
  ports.walk(program, (visit) => {
    if (!visit.inFunction) return
    for (const port of ports.mutators) {
      for (const { start, end, replacement } of mutationsOf(port, { ...visit, ...around })) found.push({ mutator: port.name, start, end, replacement })
    }
  })
  return found
}

// Whether a crush mutant's span may stand for a StrykerJS one's: the same span, or the optional chain holding it, which crush widens a site on the chain's spine to.
export const spanFits = ({ chains }: Scan, stryker: Span, crush: Span): boolean => (stryker.start === crush.start && stryker.end === crush.end) || (chains.has(spanKey(crush)) && crush.start <= stryker.start && stryker.end <= crush.end)

export type Unmatched = { edit: Edit; side: Side }

// The contexts at each unmatched span, from a second walk, so only those few copy their ancestors.
// A mutant no node spans exactly, as a case's statements removed from after its colon, is read by the innermost node holding it, the last a preorder walk meets.
export const sitesOf = (scan: Scan, unmatched: readonly Unmatched[]): Site[] => {
  const exact = new Map<string, Context[]>()
  const holders = new Map<string, Context>()
  for (const { edit } of unmatched) exact.set(spanKey(edit.mutant), [])
  const loose = unmatched.map(({ edit }) => edit.mutant)
  scan.ports.walk(scan.program, (visit) => {
    const list = exact.get(spanKey(visit.node))
    const context = (): Context => ({ ...visit, ...scan.around, ancestors: [...visit.ancestors] })
    if (list) list.push(context())
    for (const mutant of loose) {
      if (visit.node.start <= mutant.start && mutant.end <= visit.node.end) holders.set(spanKey(mutant), context())
    }
  })
  return unmatched.map(({ edit, side }) => {
    const found = exact.get(spanKey(edit.mutant)) ?? []
    const holder = holders.get(spanKey(edit.mutant))
    return { edit, side, contexts: found.length || !holder ? found : [holder] }
  })
}

// Whether a span lies inside a function, the code crush's walk mutates, read from the node at that span where crush's tree has one.
export const insideFunction = ({ spans, functions }: Scan, span: Span): boolean => spans.get(spanKey(span)) ?? functions.some((fn) => fn.start <= span.start && span.end <= fn.end && (fn.start !== span.start || fn.end !== span.end))
