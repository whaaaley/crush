import { headCloseOf, shapeOf, spacePattern } from '../crushes/fold.ts'
import { crushes } from '../crushes/crushes.ts'
import { type Fork, forksOf } from '../decisions/decisions.ts'
import { type Cfg, cfgOf } from '../graph/cfg/cfg.ts'
import { strykerMutatorNames } from '../mutators/mutators.ts'
import { outcomeMutatorName, pluginMutatorName } from '../mutators/mutator.names.ts'
import { type Forks, pluginSitesOf } from '../forks/forks.operations.ts'
import { namedFunctionsIn } from '../graph/cfg/functions.ts'
import { type Paths, pathsOf } from '../graph/cfg/paths.ts'
import type { Listener } from '../graph/walk/walk.ts'
import { hashOf, unitKeyOf } from '../record/record.operations.ts'
import type { CrushInput, MutationSettings, PlanFileInput, PlanTestInput, SwitchInput, UnitInput } from './instrument.schema.ts'
import type { Probe } from '../decisions/decide.ts'
import { groupedOf, type Mutation, type Project } from '../mutators/mutator.ts'
import { entryAt, itemAt, locate, type Node, ofType, type Parsed, parse, present, walk } from '../utils/ast.ts'
import type { CrushError } from '../utils/errors.ts'
import type { Safe } from '../utils/safe.ts'

// Where a function marks itself entered: a block body after its brace, and an expression body inside a parenthesis opened before it and closed after it.
export type Entry = { index: number; open: number; close: number | null }

// An exported function a baseline keeps the calls of, under its file and exported name: a value wrapped where it is written, or a declared function whose body runs through the capture, which keeps the function itself, so its identity and hoisting stay.
type Captured = { key: string; open: number; close: number; opening: string; closing: string }

// A value that is or may hand back a function: a function, a generator among them, or a call such as a wrapper's.
const isCapturable = (node: Node | null | undefined): node is Node => node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionExpression' || node?.type === 'CallExpression'

type Exported = Map<string, string>

// Each local name an `export { ... }` list exports, with the first name it is exported as.
const listedOf = (parsed: Parsed): Exported => {
  const listed: Exported = new Map()
  for (const statement of parsed.program.body) {
    if (statement.type !== 'ExportNamedDeclaration' || statement.declaration || statement.source) continue
    for (const { local, exported } of statement.specifiers) {
      const name = exported.type === 'Identifier' ? exported.name : String(exported.value)
      if (local.type === 'Identifier' && !listed.has(local.name)) listed.set(local.name, name)
    }
  }

  return listed
}

// How a file captures its exports: the names it calls the capture counters by, their own in a source and crush's own in a test file, since a test of the counters imports their usual names itself.
// A test file is judged as it is, so it keeps every export's own behaviour: an async declaration stays unwrapped, since moving its body makes a throwing default parameter throw rather than reject, and a wrapped value keeps the name its binding gives it.
type CaptureForm = { value: string; body: string; isExact: boolean }

// What one top-level declaration exports for capture, under the name `exportedAs` gives each local name it declares, if any.
const declaredOf = (path: string, declaration: Node, exportedAs: (local: string) => string | undefined, form: CaptureForm): Captured[] => {
  if (declaration.type === 'FunctionDeclaration') {
    // An anonymous default declaration has no local name, which only the default export reads past.
    const exported = exportedAs(declaration.id ? declaration.id.name : '')
    const { body } = declaration
    // A generator's body cannot move into an arrow, which cannot yield, so a generator declaration stays uncaptured.
    if (!exported || !body || declaration.generator || (form.isExact && declaration.async)) return []
    const key = unitKeyOf(path, exported)
    const opening = `return ${form.body}(${JSON.stringify(key)}, arguments, ${declaration.async ? 'async ' : ''}() => {`
    const moved = { key, open: body.start + 1, close: body.end - 1, opening, closing: '}) ' }
    if (!declaration.async) return [moved]
    // The function hands back the async arrow's own promise, settling when the unwrapped one would, so its own `async` is commented out.
    return [{ key: JSON.stringify([key, 'async']), open: declaration.start, close: declaration.start + 'async'.length, opening: '/* ', closing: ' */' }, moved]
  }

  if (declaration.type !== 'VariableDeclaration') return []
  return declaration.declarations.flatMap(({ id, init }) => {
    if (id.type !== 'Identifier') return []
    const exported = exportedAs(id.name)
    return exported && isCapturable(init) ? [valueOf({ key: unitKeyOf(path, exported), local: id.name, value: init, form })] : []
  })
}

type ValueInput = { key: string; local: string; value: Node; form: CaptureForm }

// A value captured where it is written, wrapped whole; an exact one is first held under its binding's name as a computed key, so a function keeps the name the binding would give it, `__proto__` included, which a plain key would make the object's prototype.
const valueOf = ({ key, local, value, form }: ValueInput): Captured => {
  const named = form.isExact ? { opening: `{ [${JSON.stringify(local)}]: `, closing: ` }[${JSON.stringify(local)}]` } : { opening: '', closing: '' }
  return { key, open: value.start, close: value.end, opening: `${form.value}(${JSON.stringify(key)}, ${named.opening}`, closing: `${named.closing})` }
}

// Every exported function a baseline captures: exported declarations, a default export, and local functions an export list names.
const capturedOf = (path: string, parsed: Parsed, form: CaptureForm): Captured[] => {
  const listed = listedOf(parsed)
  return parsed.program.body.flatMap((statement): Captured[] => {
    if (statement.type === 'ExportNamedDeclaration') return statement.declaration ? declaredOf(path, statement.declaration, (local) => local, form) : []
    if (statement.type === 'ExportDefaultDeclaration') {
      const { declaration } = statement
      if (declaration.type === 'FunctionDeclaration') return declaredOf(path, declaration, () => 'default', form)
      return isCapturable(declaration) ? [valueOf({ key: unitKeyOf(path, 'default'), local: 'default', value: declaration, form })] : []
    }

    return declaredOf(path, statement, (local) => listed.get(local), form)
  })
}

// What one file's instrumentation is built from: its forks, mutation sites and function entries, numbered from where the project's earlier files left off, and the specifier its counters import from.
type InstrumentInput = { path: string; source: string; parsed: Parsed; forks: Fork[]; sites: Mutation[]; entries: Entry[]; pointBase: number; siteBase: number; counters: string }

type HookOperator = 'case' | 'default' | 'of' | 'in' | 'value' | 'optional' | 'method' | 'callback'

// A short-circuit renders its two sides apart, so its decision is counted and forced on its own.
type Short = { index: number; probe: Probe }

// A hook renders through the counter its operator names, a case and a default also passing the discriminant to compare.
type Hook = { index: number; operator: HookOperator; discriminant: string; leftEnd: number }

type Switch = { index: number } & Mutation

// Every point, short, hook and switch on one span, rendered as one wrap.
type Wrap = {
  start: number
  end: number
  points: number[]
  shorts: Short[]
  hooks: Hook[]
  switches: Switch[]
  chain: { node: Node; terminal: Hook } | null
  loop: { isFor: boolean; index: number; testStart: number; testEnd: number; bodyStart: number } | null
  iteration: { index: number; bodyStart: number } | null
  discriminant: { start: number; end: number; name: string } | null
  conversion: { index: number; name: string; start: number; end: number } | null
}

// The counter each hook renders through, passing its span's value.
const hookNames: Record<HookOperator, string> = { case: '__c', default: '__d', of: '__o', in: '__i', value: '__v', optional: '__q', method: '__q', callback: '__f' }

const isHook = (operator: string): operator is HookOperator => Object.hasOwn(hookNames, operator)

// Every instrumented file imports the counters from one module of the instrumented tree, so the runner and each file share one copy with no global.
export const preludeOf = (counters: string, repeat = '__r', convert = '__h'): string => {
  const importOf = (name: string, local: string): string => (local === name ? name : `${name} as ${local}`)
  return `import { __t, __n, __l, ${importOf('__r', repeat)}, __s, __w, ${importOf('__h', convert)}, __c, __d, __o, __i, __v, __q, __f, __m, __e, __x, __b } from ${JSON.stringify(counters)};`
}

// Parentheses around a member keep its reference; a nested chain stays a short-circuit boundary of its own.
type ChainLink = Extract<Node, { type: 'MemberExpression' | 'CallExpression' }>

const chainParts = (node: Node): { base: Node; links: ChainLink[] } => {
  if (node.type === 'MemberExpression') {
    const { base, links } = chainParts(node.object)
    return { base, links: [...links, node] }
  }

  if (node.type === 'CallExpression') {
    const { base, links } = chainParts(node.callee)
    return { base, links: [...links, node] }
  }

  return { base: node, links: [] }
}

// The conversions a type checker alone can call for, which a baseline weighs against their argument.
const conversionNames: ReadonlySet<string> = new Set(['String', 'Number'])

const spanKeyOf = (start: number, end: number): string => JSON.stringify([start, end])

const wrapsOf = (input: InstrumentInput): Wrap[] => {
  const { forks, sites, pointBase, siteBase, parsed } = input
  // Each span gets one wrap, made the first time a point or switch covers it.
  const wraps = new Map<string, Wrap>()
  const wrapOf = (start: number, end: number): Wrap => {
    const range = spanKeyOf(start, end)
    const wrap = wraps.get(range) ?? { start, end, points: [], shorts: [], hooks: [], switches: [], chain: null, loop: null, iteration: null, discriminant: null, conversion: null }
    wraps.set(range, wrap)
    return wrap
  }

  // A labeled loop's wrap starts at its first label, so a block around it leaves `continue label` naming the loop itself.
  const labelStarts = new Map<Node, number>()
  walk(parsed.program, ({ node }) => {
    if (node.type !== 'LabeledStatement') return
    let body: Node = node.body
    while (body.type === 'LabeledStatement') body = body.body
    if (!labelStarts.has(body)) labelStarts.set(body, node.start)
  })

  for (const [offset, { probe, node }] of forks.entries()) {
    const index = pointBase + offset
    // A while's or for's statement is wrapped too, so each entry of the loop counts its own passes.
    if (node.type === 'WhileStatement') wrapOf(node.start, node.end).loop = { isFor: false, index, testStart: probe.start, testEnd: probe.end, bodyStart: node.body.start }
    if (node.type === 'ForStatement') {
      const start = labelStarts.get(node) ?? node.start
      wrapOf(start, node.end).loop = { isFor: true, index, testStart: probe.start, testEnd: probe.end, bodyStart: node.body.start }
    }
    if (node.type === 'ForInStatement' || (node.type === 'ForOfStatement' && !node.await)) {
      const start = labelStarts.get(node) ?? node.start
      wrapOf(start, node.end).iteration = { index, bodyStart: node.body.start }
    }

    const wrap = wrapOf(probe.start, probe.end)
    const { operator } = probe
    if (isHook(operator)) wrap.hooks.push({ index, operator, discriminant: probe.discriminant, leftEnd: probe.leftEnd })
    else if (operator) wrap.shorts.push({ index, probe })
    else wrap.points.push(index)
  }

  for (const [offset, site] of sites.entries()) wrapOf(site.start, site.end).switches.push({ index: siteBase + offset, ...site })

  walk(parsed.program, ({ node }) => {
    if (node.type === 'CallExpression' && !node.optional && node.callee.type === 'Identifier' && conversionNames.has(node.callee.name)) {
      const { name } = node.callee
      const [given, ...rest] = node.arguments
      const wrap = wraps.get(spanKeyOf(node.start, node.end))
      const dropped = given && !rest.length && wrap?.switches.find(({ replacement }) => replacement === input.source.slice(given.start, given.end))
      if (wrap && dropped) wrap.conversion = { index: dropped.index, name, start: given.start, end: given.end }
    }

    // A chain holding a second optional link renders link by link, so each link short-circuits the rest of its own chain alone.
    if (node.type === 'ChainExpression') {
      // Only an optional link's object or callee carries a hook, and only that link's own, so the last hook found is the chain's terminal.
      let hasOptional = false
      let prefix: { range: string; node: Node; terminal: Hook } | null = null
      for (const part of chainParts(node.expression).links) {
        const operand = part.type === 'CallExpression' ? part.callee : part.object
        const range = spanKeyOf(operand.start, operand.end)
        const [terminal] = wraps.get(range)?.hooks ?? []
        if (hasOptional && terminal) prefix = { range, node: operand, terminal }
        hasOptional ||= part.optional
      }
      if (prefix) entryAt(wraps, prefix.range, 'the wrap of a chain prefix').chain = { node: prefix.node, terminal: prefix.terminal }
    }
    if (node.type !== 'SwitchStatement') return
    // A switch's discriminant is read once into a name every case compares, so a case never reads it again.
    const hooks = node.cases.flatMap((item) => {
      const span = item.test ?? { start: item.start, end: item.start + 'default'.length }
      const wrap = wraps.get(spanKeyOf(span.start, span.end))
      return wrap ? wrap.hooks : []
    })
    if (!hooks.length) return
    const name = `__w${node.start}`
    for (const hook of hooks) hook.discriminant = name
    wrapOf(node.start, node.end).discriminant = { start: node.discriminant.start, end: node.discriminant.end, name }
  })

  return [...wraps.values()].sort((left, right) => left.start - right.start || right.end - left.end)
}

// A `default` written last becomes a case the counters match whenever it is reached, so its keyword is replaced rather than wrapped.
const hookOf = (hook: Hook, out: string): string => {
  const { index, operator, discriminant } = hook
  const name = hookNames[operator]
  if (operator === 'default') return `case ${name}(${index}, (${discriminant}))`
  if (operator === 'case') return `${name}(${index}, (${discriminant}), (${out}))`
  if (operator === 'method') return `((__r) => { const __m = __q(${index}, __r[1]); return __m === undefined ? undefined : (...__a) => globalThis.Reflect.apply(__m, __r[0], __a) })(${out})`
  return `${name}(${index}, (${out}))`
}

// Matches a call, a template, an update, an assignment or a suspension, any of which a replacement run beside its original could run twice.
// A shift assignment such as `<<=` ends in what reads as a comparison, so a lone `<` or `>` before `=` is a comparison only when no second one precedes it.
const sideEffectPattern = /[(`]|\+\+|--|(?<![=!]|(?<![<>])[<>])=(?!=)|\b(?:await|yield|delete|new)\b/

// Refuse to weigh dotted or bracketed code. A property read can execute a getter or proxy trap.
const propertyReadPattern = /\.|\[/
const canWeigh = (code: string): boolean => !sideEffectPattern.test(code) && !propertyReadPattern.test(code)

// A wrap opening an expression statement starts with `0, ` so its parenthesis never continues the line above it.
type ApplyInput = { wrap: Wrap; body: string; written: string; opensStatement: boolean; path: string }

const apply = ({ wrap, body, written, opensStatement, path }: ApplyInput): string => {
  let out = body
  // A forced test is never read, as the removal that forces it leaves no test to read.
  for (const index of wrap.points) out = `(__n(${index}) ?? __t(${index}, (${out})))`
  const expressions = wrap.switches.filter((item) => item.kind === 'expression')
  // An empty wrap is a `for` loop's missing test, which reads as true when no switch is on.
  const original = out || 'true'
  const switched = expressions.map((item) => `__s(${item.index}) ? ${groupedOf(item.replacement)} : `).join('')
  // Either form can do work the other skips, so both must pass the syntax check before the replacement can run beside the original.
  const weighed = canWeigh(written) ? expressions.filter(({ replacement }) => canWeigh(replacement)) : []
  const indices = weighed.map((item) => item.index).join(', ')
  const replacements = weighed.map(({ replacement }) => groupedOf(replacement)).join(', ')
  const value = weighed.length ? `__w([${indices}], () => [${replacements}], (${original}))` : `(${original})`
  if (expressions.length) out = `(${switched}${value})`
  // A chain renders its own terminal, the only hook its wrap holds.
  for (const hook of wrap.chain ? [] : wrap.hooks) out = hookOf(hook, out)
  for (const item of wrap.switches) {
    if (item.kind === 'disposal') {
      const { data: reparsed, error: reparseError } = parse(out, path)
      if (reparseError) throw reparseError
      const declaration = itemAt(reparsed.program.body, 0)
      if (declaration.type !== 'VariableDeclaration') throw new Error('a disposal site must cover a declaration')
      // Each binding stays in its own scope, while a hidden binding of the declaration's kind holds the resource that disposes it, left undefined while the switch is on.
      out = declaration.declarations
        .map((declarator, position) => {
          const { id } = declarator
          const name = out.slice(id.start, id.typeAnnotation ? id.typeAnnotation.start : id.end)
          return `const ${out.slice(declarator.start, declarator.end)}; ${declaration.kind} __dispose${item.index}_${position} = __s(${item.index}) ? undefined : ${name};`
        })
        .join(' ')
    }
    if (item.kind === 'block') out = `{ if (!__s(${item.index})) ${out} }`
    // A statement with a replacement runs it in place of the statement, as a `break` turned `return`.
    if (item.kind === 'statements') out = `if (!__s(${item.index})) { ${out} }${item.replacement ? ` else { ${item.replacement} }` : ''}`
  }

  return opensStatement && out.startsWith('(') ? `0, ${out}` : out
}

// A logical assignment reads its target again to write it, writing where its short-circuit would run its right side.
const assignBody = ({ index, probe }: Short, left: string, right: string): string => {
  const decision = probe.operator === '??=' ? `(${left}) != null` : `(${left})`
  const write = `(${left} = (${right}))`
  const [onTrue, onFalse] = probe.operator === '&&=' ? [write, `(${left})`] : [`(${left})`, write]
  return `(__t(${index}, ${decision}) ? ${onTrue} : ${onFalse})`
}

// A computed target's object, key and value are read once before the right side runs, so recursion cannot replace the captured target.
const computedAssignBody = ({ index, probe }: Short, object: string, property: string, right: string): string => {
  const kept = `__k[${index}]`
  const value = `${kept}[2]`
  const decision = probe.operator === '??=' ? `${value} != null` : value
  const target = object === 'super' ? `super[${kept}[1]]` : `${kept}[0][${kept}[1]]`
  const write = `(${target} = (${right}))`
  const [onTrue, onFalse] = probe.operator === '&&=' ? [write, value] : [value, write]
  const key = `globalThis.Reflect.ownKeys({ [${property}]: 0 })[0]`
  const capture = object === 'super' ? `((__p) => [this, __p, super[__p]])(${key})` : `((__o, __p) => [__o, __p, __o[__p]])((${object}), ${key})`
  return `(${kept} = ${capture}, __t(${index}, ${decision}) ? ${onTrue} : ${onFalse})`
}

// A short-circuit's true side is its left side holding, truthy under `&&` and `||` and present under `??`; `&&` runs its right side there, `||` and `??` return the left value.
const shortBody = (short: Short, left: string, right: string): string => {
  const { index, probe } = short
  if (probe.operator.endsWith('=')) return assignBody(short, left, right)
  const kept = `__k[${index}]`
  const decision = probe.operator === '??' ? `${kept} != null` : kept
  const [onTrue, onFalse] = probe.operator === '&&' ? [`(${right})`, kept] : [kept, `(${right})`]
  return `(${kept} = (${left}), __t(${index}, ${decision}) ? ${onTrue} : ${onFalse})`
}

// Matches the `?.` opening an optional call's arguments, with any space before it.
const optionalCallPattern = /^\s*\?\./

// How much of a source stays ahead of the prelude.
// A pragma such as `/** @jsx h */` counts only among a file's leading comments, so those stay ahead of it.
// A decorator can open the file ahead of the statement it decorates, so the head ends at the first text no comment or space covers rather than at the first statement.
const headLengthOf = (source: string, parsed: Parsed): number => {
  const commentEnds = new Map(parsed.comments.map(({ start, end }) => [start, end]))
  let headLength = parsed.program.hashbang ? parsed.program.hashbang.end : 0
  for (let end = commentEnds.get(headLength); end !== undefined || spacePattern.test(source.charAt(headLength)); end = commentEnds.get(headLength)) headLength = end ?? headLength + 1
  return headLength
}

// One file's source with a counter on every fork side and a switch on every mutation site, both answered by the counters module it imports.
export const instrumented = (input: InstrumentInput): string => {
  const { source, parsed, forks } = input
  const statements = new Set<number>()
  const names = new Set<string>()
  walk(parsed.program, ({ node }) => {
    if (node.type === 'ExpressionStatement') statements.add(node.start)
    if (node.type === 'Identifier') names.add(node.name)
  })
  const unusedNameOf = (start: string): string => {
    let name = start
    while (names.has(name)) name += '_'
    return name
  }

  const repeat = unusedNameOf('__r')
  const convert = unusedNameOf('__h')
  // Temporaries for a chain's links number on from the forks, so none shares a slot of `__k` a fork uses.
  let nextTemporary = input.pointBase + forks.length
  // Each entry opens in the first stretch of source reaching its offset, and an expression body closes only in the render that opened it, so a wrap ending where the body ends closes inside it.
  const openedIn = new Map<number, number>()
  const closed = new Set<number>()
  let renders = 0
  const captured = capturedOf(input.path, parsed, { value: '__x', body: '__b', isExact: false })
  const capturedIn = new Map<string, number>()
  const capturedClosed = new Set<string>()
  const sliceOf = (from: number, to: number, frame: number): string => {
    const marks: { at: number; text: string }[] = []
    for (const { index, open, close } of input.entries) {
      if (!openedIn.has(index) && from <= open && open <= to) {
        openedIn.set(index, frame)
        marks.push({ at: open, text: close === null ? `__e(${index});` : `(__e(${index}), ` })
      }

      const isClosing = close !== null && openedIn.get(index) === frame && !closed.has(index) && from <= close && close <= to
      if (isClosing) {
        closed.add(index)
        marks.push({ at: close, text: ')' })
      }
    }

    // An exported function's capture wrap opens and closes in one render, as an expression body's mark does, so a switch replacing the whole function stays inside it.
    for (const { key, open, close, opening, closing } of captured) {
      if (!capturedIn.has(key) && from <= open && open <= to) {
        capturedIn.set(key, frame)
        marks.push({ at: open, text: opening })
      }

      if (capturedIn.get(key) === frame && !capturedClosed.has(key) && from <= close && close <= to) {
        capturedClosed.add(key)
        marks.push({ at: close, text: closing })
      }
    }

    const parts: string[] = []
    let cursor = from
    for (const { at, text } of marks.toSorted((left, right) => left.at - right.at)) {
      parts.push(source.slice(cursor, at), text)
      cursor = at
    }
    parts.push(source.slice(cursor, to))
    return parts.join('')
  }

  const render = (from: number, to: number, wraps: Wrap[]): string => {
    const frame = renders++
    const parts: string[] = []
    let cursor = from
    let next = 1
    let wrap = wraps[0]
    while (wrap) {
      const inner: Wrap[] = []
      let nested = wraps[next]
      while (nested && nested.start < wrap.end) {
        inner.push(nested)
        nested = wraps[++next]
      }
      const opensStatement = statements.has(wrap.start) && wrap.start !== from
      parts.push(sliceOf(cursor, wrap.start, frame), apply({ wrap, body: bodyOf(wrap, inner), written: source.slice(wrap.start, wrap.end), opensStatement, path: parsed.path }))
      cursor = wrap.end
      wrap = wraps[next++]
    }
    parts.push(sliceOf(cursor, to, frame))
    return parts.join('')
  }

  // One logical expression fills a span, so a wrap holds at most one short-circuit, whose sides render apart.
  const bodyOf = (wrap: Wrap, inner: Wrap[]): string => {
    if (wrap.discriminant) {
      const { start, end, name } = wrap.discriminant
      const value = render(
        start,
        end,
        inner.filter((item) => item.end <= end),
      )
      const after = render(
        end,
        wrap.end,
        inner.filter((item) => item.end > end),
      )
      return `{ const ${name} = (${value}); ${source.slice(wrap.start, start)}${name}${after} }`
    }
    if (wrap.conversion) {
      const { index, name, start, end } = wrap.conversion
      return `${convert}(${index}, ${name}, (${render(start, end, inner)}))`
    }
    if (wrap.chain) return chainBody(wrap.chain, wrap, inner)
    if (wrap.iteration) {
      const { index, bodyStart } = wrap.iteration
      const pass = unusedNameOf(`__p${index}`)
      const head = render(
        wrap.start,
        bodyStart,
        inner.filter((item) => item.start < bodyStart),
      )
      const body = render(
        bodyStart,
        wrap.end,
        inner.filter((item) => item.start >= bodyStart),
      )
      return `{ let ${pass} = 0; ${head}{ ${repeat}(${index}, ++${pass}); ${body} } }`
    }

    if (wrap.loop) {
      // A while becomes a for counting the passes of this entry, which a label, break or continue reads as the same loop, and `__l` ends before a second pass when the loop is forced to one.
      // A for keeps its own head inside a block declaring its counter, fresh on each entry, its labels inside the block with it.
      const { isFor, index, testStart, testEnd, bodyStart } = wrap.loop
      const pass = unusedNameOf(`__p${index}`)
      const test = render(
        testStart,
        testEnd,
        inner.filter((item) => item.start >= testStart && item.end <= testEnd),
      )
      const counted = `__l(${index}, ${pass}++) && (${test}) && ${repeat}(${index}, ${pass})`
      if (isFor) {
        const head = render(
          wrap.start,
          testStart,
          inner.filter((item) => item.start < testStart),
        )
        const rest = render(
          testEnd,
          wrap.end,
          inner.filter((item) => item.end > testEnd),
        )
        return `{ let ${pass} = 0; ${head}${counted}${rest} }`
      }

      const close = headCloseOf({ source, comments: parsed.comments, testEnd, bodyStart })
      const rest = render(
        close,
        wrap.end,
        inner.filter((item) => item.start >= close),
      )
      return `for (let ${pass} = 0; ${counted}; )${rest}`
    }
    const method = wrap.hooks.find((hook) => hook.operator === 'method')
    if (method) {
      const end = method.leftEnd
      const object = render(
        wrap.start,
        end,
        inner.filter((item) => item.end <= end),
      )
      const member = render(
        end,
        wrap.end,
        inner.filter((item) => item.end > end),
      )
      if (object === 'super') return `[this, super${member}]`
      return `[(__k[${method.index}] = (${object})), __k[${method.index}]${member}]`
    }
    const [short] = wrap.shorts
    if (!short) return render(wrap.start, wrap.end, inner)
    const { leftStart, leftEnd, rightStart, rightEnd, reference } = short.probe
    const right = render(
      rightStart,
      rightEnd,
      inner.filter((item) => item.start >= rightStart),
    )
    if (reference) {
      const object = render(
        reference.objectStart,
        reference.objectEnd,
        inner.filter((item) => item.end <= reference.objectEnd),
      )
      const property = render(
        reference.propertyStart,
        reference.propertyEnd,
        inner.filter((item) => item.start >= reference.propertyStart && item.end <= reference.propertyEnd),
      )
      return computedAssignBody(short, object, property, right)
    }
    // No wrap starts on the operator between the sides, so one test sorts each inner wrap to its side.
    const left = render(
      leftStart,
      leftEnd,
      inner.filter((item) => item.start < rightStart),
    )
    return shortBody(short, left, right)
  }

  // A chain of several optional links, each link short-circuiting the rest, with the last native optional operation left in place so delete, tags and later calls keep their reference.
  const chainBody = ({ node, terminal }: NonNullable<Wrap['chain']>, wrap: Wrap, inner: Wrap[]): string => {
    const { base, links } = chainParts(node)
    const consumed = new Set<Hook | undefined>()
    const wrapsBySpan = new Map([wrap, ...inner].map((item) => [spanKeyOf(item.start, item.end), item]))
    // Each link's object or callee holds at most its own optional or method hook, and an optional link always has one, since every optional member and call is a decision.
    const hooks = links.map((part) => {
      const at = part.type === 'MemberExpression' ? part.object : part.callee
      const [hook] = wrapsBySpan.get(spanKeyOf(at.start, at.end))?.hooks ?? []
      consumed.add(hook)
      return hook
    })
    const remaining = inner.map((item) => ({ ...item, hooks: item.hooks.filter((hook) => !consumed.has(hook)) }))
    const fragment = (start: number, end: number): string => {
      return render(
        start,
        end,
        remaining.filter((item) => item.start >= start && item.end <= end),
      )
    }
    type Reference = { object: string; member: string }
    const bind = (reference: Reference, hook: Hook): string => {
      const kept = `__k[${nextTemporary++}]`
      const pair = reference.object === 'super' ? `[this, super${reference.member}]` : `[(${kept} = (${reference.object})), ${kept}${reference.member}]`
      return hookOf(hook, pair)
    }
    const guard = (checked: string, follow: (kept: string) => string): string => {
      const kept = `__k[${nextTemporary++}]`
      return `(${kept} = (${checked}), ${kept} == null ? undefined : ${follow(kept)})`
    }
    const step = (position: number, value: string, reference: Reference | null): string => {
      const part = links[position]
      if (!part) return terminal.operator === 'method' && reference ? bind(reference, terminal) : hookOf(terminal, value)
      const hook = hooks[position]
      if (part.type === 'MemberExpression') {
        const property = fragment(part.property.start, part.property.end)
        const member = part.computed ? `[${property}]` : `.${property}`
        const follow = (object: string): string => step(position + 1, `${object}${member}`, { object, member })
        return part.optional ? guard(hookOf(present(hook), value), follow) : follow(value)
      }
      const args = fragment(part.callee.end, part.end).replace(optionalCallPattern, '')
      if (!part.optional) return step(position + 1, `${value}${args}`, null)
      const callee = reference ? bind(reference, present(hook)) : hookOf(present(hook), value)
      return guard(callee, (kept) => step(position + 1, `${kept}${args}`, null))
    }
    return step(0, fragment(base.start, base.end), null)
  }

  const headLength = headLengthOf(source, parsed)
  // `__k` holds a value between reading it and handing it on, so forcing a side changes only the decision and never reads it twice.
  return `${source.slice(0, headLength)}${preludeOf(input.counters, repeat, convert)}__m(${JSON.stringify(input.path)});const __k = [];${render(headLength, source.length, wrapsOf(input))}`
}

type Unit = { name: string; start: number; end: number; body: Node; parent: Unit | null }

// Every function of a source with a body, each a unit of its own, since a function made in one call can run in another without its maker being entered.
// A function goes by the name the project gives it, or else by its maker's name and its place among the maker's unnamed functions, the top level's as `<top>`.
const unitsIn = (source: string, parsed: Parsed, paths: Paths): Unit[] => {
  const named = new Map(namedFunctionsIn(source, parsed, paths).map(({ name, node }) => [node, name]))
  const byNode = new Map<Node, Unit>()
  const counts = new Map<string, number>()
  walk(parsed.program, ({ node, ancestors }) => {
    if (node.type !== 'FunctionDeclaration' && node.type !== 'FunctionExpression' && node.type !== 'ArrowFunctionExpression') return
    const { body } = node
    if (!body) return
    const [maker] = ancestors.flatMap((ancestor) => byNode.get(ancestor) ?? []).toReversed()
    const base = maker?.name ?? '<top>'
    const count = counts.get(base) ?? 0
    counts.set(base, count + 1)
    byNode.set(node, { name: named.get(node) ?? `${base}/${count}`, start: node.start, end: node.end, body, parent: maker ?? null })
  })
  return [...byNode.values()]
}

// A text with each of the given units' spans replaced by its name, so an edit inside one changes only its own hash.
type OutlineEdit = { start: number; end: number; text: string }

const outlined = (source: string, from: number, to: number, inner: OutlineEdit[]): string => {
  const parts: string[] = []
  let cursor = from
  for (const { text, start, end } of inner) {
    parts.push(source.slice(cursor, start), text)
    cursor = end
  }
  parts.push(source.slice(cursor, to))
  return parts.join('')
}

// A source's units with their hashes: first its top level, which runs as the source loads, then each function, each with the functions it makes left out.
export const unitsOf = (source: string, parsed: Parsed, paths: Paths, unitBase: number, edits: OutlineEdit[] = []): { units: UnitInput[]; entries: Entry[] } => {
  const found = unitsIn(source, parsed, paths)
  const childrenOf = Map.groupBy(found, ({ parent }) => parent)
  const textOf = (unit: Unit | null): string => {
    const from = unit?.start ?? 0
    const to = unit?.end ?? source.length
    const children = childrenOf.get(unit) ?? []
    const spans = children.map(({ start, end, name }) => ({ start, end, text: `<${name}>` }))
    for (const edit of edits) {
      if (edit.start < from || edit.end > to) continue
      if (children.some(({ start, end }) => start <= edit.start && edit.end <= end)) continue
      spans.push(edit)
    }

    return outlined(
      source,
      from,
      to,
      spans.sort((left, right) => left.start - right.start),
    )
  }
  const units = [{ index: unitBase, name: '', hash: hashOf(textOf(null)) }, ...found.map((unit, offset) => ({ index: unitBase + offset + 1, name: unit.name, hash: hashOf(textOf(unit)) }))]
  const entries = found.map(({ body }, offset) => {
    const index = unitBase + offset + 1
    return body.type === 'BlockStatement' ? { index, open: body.start + 1, close: null } : { index, open: body.start, close: body.end }
  })
  return { units, entries }
}

// The listeners a caller adds hear the plan's own walk of the file, as a graph collecting its nodes.
type PlanTestOfInput = { path: string; hash: string; source: string; parsed: Parsed; unitBase: number; counters: string; listeners?: readonly Listener[] }

// A test file's code with every function marking itself entered and the file marking itself loaded, through counters imported under names of crush's own, since a test of the counters imports their usual names itself.
// A function nested in another closes its mark first where both end at once.
// An exported function's capture wrap holds its entry mark, so it opens before and closes after every mark inside it, which keeps the calls a test makes to an export of its own file.
const markedTestOf = (path: string, source: string, parsed: Parsed, entries: Entry[], counters: string, justificationMarks: Span[]): string => {
  const capturedMarks = capturedOf(path, parsed, { value: '__crushCaptured', body: '__crushCapturedBody', isExact: true }).flatMap(({ open, close, opening, closing }) => [
    { at: open, order: -1, text: opening },
    { at: close, order: -open, text: closing },
  ])
  const marks = entries
    .flatMap(({ index, open, close }) => [{ at: open, order: 0, text: close === null ? `__crushEntered(${index});` : `(__crushEntered(${index}), ` }, ...(close === null ? [] : [{ at: close, order: -open, text: ')' }])])
    .concat(capturedMarks)
  for (const { start, end } of justificationMarks) {
    marks.push({ at: start, order: 0, text: `__crushJustifies(${JSON.stringify(path)}, ` }, { at: end, order: 0, text: ')' })
  }
  marks.sort((left, right) => left.at - right.at || left.order - right.order)
  const headLength = headLengthOf(source, parsed)
  const justificationImport = justificationMarks.length ? ', __j as __crushJustifies' : ''
  const imported = `import { __e as __crushEntered, __m as __crushLoaded, __x as __crushCaptured, __b as __crushCapturedBody${justificationImport} } from ${JSON.stringify(counters)};`
  const parts = [source.slice(0, headLength), `${imported}__crushLoaded(${JSON.stringify(path)});`]
  let cursor = headLength
  for (const { at, text } of marks) {
    parts.push(source.slice(cursor, at), text)
    cursor = at
  }
  parts.push(source.slice(cursor))
  return parts.join('')
}

const namedProperty = (node: Node | undefined, name: string): boolean => {
  if (node?.type !== 'Property' || node.computed) return false
  return (node.key.type === 'Identifier' && node.key.name === name) || (node.key.type === 'Literal' && node.key.value === name)
}

const literalEntries = (node: Node): boolean => {
  return node.type === 'ArrayExpression' && node.elements.every((entry) => entry?.type === 'ObjectExpression' && entry.properties.every((field) => field.type === 'Property' && !field.computed && field.value.type === 'Literal'))
}

const describesOf = (parsed: Parsed, { references, definitions }: Paths): ((callee: Node) => boolean) => {
  const imported = new Set<Node>()
  for (const statement of parsed.program.body) {
    if (statement.type !== 'ImportDeclaration' || (statement.source.value !== 'vite-plus/test' && statement.source.value !== 'vitest')) continue
    for (const specifier of statement.specifiers) {
      if (specifier.type === 'ImportSpecifier' && specifier.imported.type === 'Identifier' && specifier.imported.name === 'describe') imported.add(specifier)
    }
  }

  const bound = new Map(references.map(({ identifier, variable }) => [identifier, definitions.get(variable)]))
  return (callee) => {
    const definition = bound.get(callee)
    return definition === undefined || imported.has(definition)
  }
}

// Blanks each entry's basis, which a refresh writes, and leaves the rest of the list as written.
const basesIn = (list: Node): OutlineEdit[] => {
  if (list.type !== 'ArrayExpression') return []
  const fields = list.elements.flatMap((entry) => (entry?.type === 'ObjectExpression' ? entry.properties : []))
  return fields.flatMap((field) => (field.type === 'Property' && namedProperty(field, 'basis') ? [{ start: field.value.start, end: field.value.end, text: 'null' }] : []))
}

// Whether a test file's code names its metadata or its justifications, as code reading them does, and not only writes them as the options of a suite or test.
const namesMetadata = (parsed: Parsed): boolean => {
  let isNamed = false
  walk(parsed.program, ({ node, parent, key }) => {
    const name = node.type === 'Identifier' ? node.name : node.type === 'Literal' ? node.value : null
    if (name !== 'justifies' && name !== 'meta') return
    // `import.meta` is the module's own.
    if (parent?.type === 'MetaProperty') return
    const written = name === 'meta' ? 'ObjectExpression' : 'ArrayExpression'
    const isOption = parent?.type === 'Property' && key === 'key' && !parent.computed && parent.value.type === written
    if (!isOption) isNamed = true
  })
  return isNamed
}

const suiteMetadataOf = (source: string, parsed: Parsed, paths: Paths): { edits: OutlineEdit[]; marks: Span[] } => {
  const edits: OutlineEdit[] = []
  const marks: Span[] = []
  if (!source.includes('describe')) return { edits, marks }
  let isSuite: ReturnType<typeof describesOf> | undefined
  let isNamed: boolean | undefined
  walk(parsed.program, ({ node }) => {
    if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier' || node.callee.name !== 'describe') return
    const [title, options, body] = node.arguments
    if (!title || !options) return
    if (node.arguments.length !== 3 || !body || options.type !== 'ObjectExpression') return
    if (options.properties.some((property) => property.type !== 'Property' || property.computed)) return
    const meta = options.properties.find((property) => namedProperty(property, 'meta'))
    if (meta?.type !== 'Property' || meta.value.type !== 'ObjectExpression') return
    const metadata = meta.value
    if (metadata.properties.some((property) => property.type !== 'Property' || property.computed)) return
    const justification = metadata.properties.find((property) => namedProperty(property, 'justifies'))
    if (justification?.type !== 'Property' || !literalEntries(justification.value)) return
    isSuite ??= describesOf(parsed, paths)
    if (!isSuite(node.callee)) return
    marks.push(justification.value)
    // A file whose own code names them can read them in ways no getter sees, as their count in a list saved while it loads, so its units keep their text.
    isNamed ??= namesMetadata(parsed)
    if (isNamed) edits.push(...basesIn(justification.value))
    else edits.push({ start: justification.value.start, end: justification.value.end, text: '[]' })
  })

  return { edits, marks }
}

// The meta fields a test states for crush's own questions, which no verdict reads.
const questionMetaNames = ['steps', 'stepsReason', 'answers']

// Blanks each literal steps, stepsReason or answers value in a test's own meta, so editing one stales no verdict that rests on the test.
const testMetadataEditsOf = (source: string, parsed: Parsed): OutlineEdit[] => {
  const edits: OutlineEdit[] = []
  if (!source.includes('meta')) return edits
  walk(parsed.program, ({ node }) => {
    if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier' || (node.callee.name !== 'it' && node.callee.name !== 'test')) return
    const [, options] = node.arguments
    if (options?.type !== 'ObjectExpression') return
    const meta = options.properties.find((property) => namedProperty(property, 'meta'))
    if (meta?.type !== 'Property' || meta.value.type !== 'ObjectExpression') return
    for (const property of meta.value.properties) {
      if (property.type !== 'Property' || property.value.type !== 'Literal') continue
      if (questionMetaNames.some((name) => namedProperty(property, name))) edits.push({ start: property.value.start, end: property.value.end, text: 'null' })
    }
  })

  return edits
}

// One test file's code with every function marking itself entered, and its part of the plan, so a verdict rests on the bodies its witnesses ran rather than the whole file.
// The scan comes back too, so the whole-project graph reads the file's scopes without walking it again.
export const planTestOf = ({ path, hash, source, parsed, unitBase, counters, listeners = [] }: PlanTestOfInput): Safe<{ code: string; plan: PlanTestInput; paths: Paths }, CrushError> => {
  const { data: paths, error } = pathsOf(parsed, listeners)
  if (error) return { data: null, error }
  const { edits: suiteEdits, marks } = suiteMetadataOf(source, parsed, paths)
  const edits = [...suiteEdits, ...testMetadataEditsOf(source, parsed)].toSorted((a, b) => a.start - b.start)
  const { units, entries } = unitsOf(source, parsed, paths, unitBase, edits)
  const metadataHash = marks.length ? hashOf(outlined(source, 0, source.length, edits)) : undefined
  const code = markedTestOf(path, source, parsed, entries, counters, marks)
  return { data: { code, plan: { path, hash, metadataHash, units }, paths }, error: null }
}

// Matches a character a regular expression reads as more than itself.
export const regexSpecialPattern = /[.+?^${}()|[\]\\]/g

// Whether a name is one a list names, each entry a name or a pattern whose `*` stands for any run of characters.
const namedBy = (names: readonly string[]): ((name: string) => boolean) => {
  const patterns = names.map((entry) => new RegExp(`^${entry.replace(regexSpecialPattern, '\\$&').replaceAll('*', '.*')}$`))
  return (name) => patterns.some((pattern) => pattern.test(name))
}

type Span = { start: number; end: number }

// The spans the settings leave without a site or crush: every call to an excluded function, or to a name bound to what one returns, as `const card = cva(...)` binds `card`, and the value of every excluded property.
const excludedSpansOf = (program: Node, { excludedCalls, excludedProps }: Pick<MutationSettings, 'excludedCalls' | 'excludedProps'>): Span[] => {
  const isExcludedCall = namedBy(excludedCalls)
  const isExcludedProp = namedBy(excludedProps)
  const bound = new Set<string>()
  walk(program, ({ node }) => {
    if (node.type !== 'VariableDeclarator' || node.id.type !== 'Identifier' || node.init?.type !== 'CallExpression') return
    if (node.init.callee.type === 'Identifier' && isExcludedCall(node.init.callee.name)) bound.add(node.id.name)
  })
  const spans: Span[] = []
  walk(program, ({ node }) => {
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && (isExcludedCall(node.callee.name) || bound.has(node.callee.name))) spans.push(node)
    if (node.type !== 'Property' || node.computed) return
    const key = node.key.type === 'Identifier' ? node.key.name : node.key.type === 'Literal' ? String(node.key.value) : ''
    if (isExcludedProp(key)) spans.push(node.value)
  })
  return spans
}

type PlanFileOfInput = {
  path: string
  hash: string
  source: string
  parsed: Parsed
  project: Project
  forkPlugins: Forks
  mutation: MutationSettings
  pointBase: number
  siteBase: number
  unitBase: number
  counters: string
  listeners?: readonly Listener[]
}

// One source's instrumented code and its part of the plan: a counter per fork, a switch per mutator site, and each crush judged by forcing its fork's point.
// A ConditionalExpression mutant forcing a fork's own span to true or false is the force-fork crush already, so it is left out.
// Each site's key names its kind, file, function, code and replacement, and which occurrence of all that it is, never a line.
// The scan comes back too, so the whole-project graph reads the file's scopes without walking it again.
export const planFileOf = (input: PlanFileOfInput): Safe<{ code: string; plan: PlanFileInput; cfg: Cfg }, CrushError> => {
  const { path, hash, source, parsed, project, forkPlugins, mutation, pointBase, siteBase, unitBase, counters, listeners } = input
  const { data: cfg, error: broken } = cfgOf({ source, parsed, project, listeners })
  if (broken) return { data: null, error: broken }
  const { data: removals, error: refusal } = pluginSitesOf({ path, source, parsed, project, bindings: cfg.bindings, forks: forkPlugins })
  if (refusal) return { data: null, error: refusal }
  // Each fork plugin's removal of a call is planned as one more site, under the plugin mutator's name and the functions holding the call.
  const pluginSites = removals.map((site) => Object.assign(site, { mutator: pluginMutatorName, owner: cfg.ownerOf(site.start) }))
  const at = locate(source)
  const excludedSpans = excludedSpansOf(parsed.program, mutation)
  const isInExcluded = ({ start, end }: Span): boolean => excludedSpans.some((span) => start >= span.start && end <= span.end)
  // A fork inside a span the settings exclude decides nothing a test should pin, so it gets no counter and no side counts toward cov.
  const forks = forksOf(cfg.decisions).filter(({ node }) => !isInExcluded(node))
  // A fork's plain test or operand, as a per-item callback's answer, and the left side of an `&&` or `||` are what force-fork and drop-operand force to a boolean, so a ConditionalExpression mutant doing the same there repeats their crush.
  // Forcing a `??` left side to a boolean gives that boolean, which no crush does, so that mutant stays.
  const forcedSpanOf = ({ kind, node, probe }: (typeof forks)[number]): Span | null => {
    if (kind !== 'short') return probe.operator === '' ? probe : null
    const short = ofType(node, 'LogicalExpression')
    return short.operator === '??' ? null : short.left
  }
  const forcedSpans = new Set(forks.flatMap((fork) => forcedSpanOf(fork) ?? []).map(({ start, end }) => spanKeyOf(start, end)))
  const isOverlap = (site: Cfg['sites'][number]): boolean => site.mutator === 'ConditionalExpression' && forcedSpans.has(spanKeyOf(site.start, site.end)) && (site.replacement === 'true' || site.replacement === 'false')
  // A site whose replacement is the code it replaces changes nothing, so no test could ever catch it.
  const isIdentical = (site: Cfg['sites'][number]): boolean => source.slice(site.start, site.end) === site.replacement
  // The question names the plugin's declared removal while the switch runs the rendered expression.
  const shownOf = new Map<Cfg['sites'][number], string>(pluginSites.map((site) => [site, site.shown]))
  const excludedMutators = new Set<string>([...mutation.excludedMutators, ...(mutation.outcomes ? [] : [outcomeMutatorName])])
  const left = { excluded: 0, overlap: 0 }
  // An excluded mutator of crush's own counts nowhere, so the excluded count stays StrykerJS's and the spans'.
  const kept = [...cfg.sites, ...pluginSites].filter((site) => {
    if (isIdentical(site)) return false
    if (excludedMutators.has(site.mutator) && !strykerMutatorNames.has(site.mutator)) return false
    if (excludedMutators.has(site.mutator) || isInExcluded(site)) {
      left.excluded += 1
      return false
    }

    if (!isOverlap(site)) return true
    left.overlap += 1
    return false
  })
  // An edit one of crush's own mutators makes that StrykerJS's or an earlier own one already makes is judged once, under the first.
  // An outcome mutant always stands apart, since it asks what the function gives rather than whether a test tells one edit apart.
  const editOf = ({ start, end, replacement }: Cfg['sites'][number]): string => JSON.stringify([start, end, replacement])
  const made = new Set(kept.filter(({ mutator }) => strykerMutatorNames.has(mutator)).map(editOf))
  const sites = kept.filter((site) => {
    if (strykerMutatorNames.has(site.mutator) || site.mutator === outcomeMutatorName) return true
    const edit = editOf(site)
    if (!made.has(edit)) {
      made.add(edit)
      return true
    }

    left.overlap += 1
    return false
  })
  const seen = new Map<string, number>()
  const keyOf = (parts: string[]): string => {
    const base = JSON.stringify(parts)
    const occurrence = seen.get(base) ?? 0
    seen.set(base, occurrence + 1)
    return JSON.stringify([...parts, occurrence])
  }

  const points = forks.map((fork, offset) => ({ index: pointBase + offset, decision: fork.id, kind: fork.kind }))
  const pointOf = new Map(points.map((point) => [point.decision, point]))
  const forkOf = new Map(forks.map((fork) => [fork.id, fork]))
  const switches: SwitchInput[] = sites.map((site, offset) => {
    const code = source.slice(site.start, site.end)
    const shown = shownOf.get(site) ?? site.replacement
    const replacement = site.kind === 'expression' ? groupedOf(shown) : shown
    const key = keyOf([site.mutator, path, site.owner, code, site.replacement])
    return { index: siteBase + offset, key, mutator: site.mutator, owner: site.owner, code, replacement, start: site.start, line: at(site.start).line }
  })
  const shape = shapeOf(source, parsed)
  // A crush inside a span the settings exclude decides nothing a test should pin, as a class picked inside `cva(...)`, so it is left out with the sites there.
  const crushSites = crushes.flatMap((crush) => crush.sitesIn({ source, parsed, forks, shape }).flatMap((site) => (isInExcluded(site) ? [] : [{ crush: crush.name, site }])))
  // Each site carries what its removal forces, so every site is judged, a while run once included.
  const judged: CrushInput[] = crushSites.map(({ crush, site }) => {
    const point = entryAt(pointOf, site.decision, `the fork of crush ${crush}`)
    const code = source.slice(site.start, site.end)
    // A plain test or a braced callback forced to a value is never run, so the work its code does is skipped.
    const { kind, owner, probe } = entryAt(forkOf, site.decision, `the fork of crush ${crush}`)
    const isUnread = probe.operator === '' || probe.operator === 'callback'
    const skips = isUnread && site.forced !== 'once' && sideEffectPattern.test(source.slice(probe.start, probe.end))
    const forcedEffect =
      crush === 'force-fork' && (kind === 'short' || kind === 'logicalAssign')
        ? { kind, code: kind === 'short' ? source.slice(probe.start, probe.end) : code, always: kind === 'short' ? site.forced === (probe.operator === '&&') : site.edits.some(({ text }) => text === '=') }
        : undefined
    return {
      key: keyOf([crush, path, owner, code, site.side]),
      crush,
      decision: site.decision,
      side: site.side,
      point: point.index,
      start: site.start,
      end: site.end,
      forced: site.forced,
      skips,
      forcedEffect,
      owner,
      code,
      edits: site.edits,
      dedents: site.dedents,
      line: at(site.start).line,
    }
  })
  const { units, entries } = unitsOf(source, parsed, cfg.paths, unitBase)
  const code = instrumented({ path, source, parsed, forks, sites, entries, pointBase, siteBase, counters })
  return { data: { code, plan: { path, hash, points, switches, crushes: judged, units, left }, cfg }, error: null }
}
