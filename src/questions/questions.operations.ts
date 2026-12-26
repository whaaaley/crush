import type { ExportCallOutput } from '../capture/capture.schema.ts'
import type { OwnRead } from '../graph/symbols/reads.ts'
import { decodeReachKey, exportKey } from '../graph/symbols/keys.ts'
import type { ReachEdgeOutput, ReachNodeOutput } from '../graph/symbols/symbols.schema.ts'
import { outcomeMutatorName } from '../mutators/mutator.names.ts'
import { groupedBooleanReplacements } from '../mutators/mutator.ts'
import { stepLimitFactor, stepLimitFloor } from '../judge/counters.ts'
import type { Removable } from '../judge/judge.operations.ts'
import type { TestName } from '../judge/judge.schema.ts'
import { unitFieldsOf, unitKeyOf } from '../record/record.operations.ts'
import { entryAt, itemAt } from '../utils/lookup.ts'
import type { QuestionInput, QuestionOutput } from './questions.schema.ts'

// Matches a run of backticks.
const backtickRunPattern = /`+/g

// Matches a line break with the indentation around it.
const lineBreakPattern = /\s*\n\s*/g

// Quotes code on one line the way Markdown does, fenced by one backtick more than its longest run and padded when it starts or ends with one.
export const quote = (code: string): string => {
  const flat = code.replace(lineBreakPattern, ' ').trim()
  const longest = Math.max(0, ...(flat.match(backtickRunPattern) ?? []).map((run) => run.length))
  const fence = '`'.repeat(longest + 1)
  const pad = flat.startsWith('`') || flat.endsWith('`') ? ' ' : ''
  return `${fence}${pad}${flat}${pad}${fence}`
}

// The function a question sits in, or the module's top level when it sits in none.
const ownerOf = (name: string): string => (name ? quote(name) : 'the module')

// Steps and answers questions word themselves from what their tests did.
type Worded = Exclude<QuestionInput['kind'], 'steps' | 'answers'>

// Each kind's ask and its two answers, yes first.
const wordings: Record<Worded, (item: QuestionInput) => Pick<QuestionOutput, 'ask' | 'answers'>> = {
  crush: ({ function: name, code }) => ({ ask: `No test fails without ${quote(code)} in ${ownerOf(name)}. Remove it?`, answers: ['yes: remove it', 'no: add a test that fails without it'] }),
  reach: ({ function: name, code }) => ({ ask: `Can any input run ${quote(code)} in ${ownerOf(name)}?`, answers: ['yes: add that input', 'no: delete it'] }),
  call: ({ code }) => ({ ask: `Can any input call ${quote(code)}?`, answers: ['yes: add a test that calls it', 'no: delete it'] }),
  matter: ({ function: name, code }) => ({ ask: `Should ${quote(code)} matter in ${ownerOf(name)}?`, answers: ['yes: add an input where its value changes the result', 'no: remove it'] }),
  side: ({ function: name, code, replacement: side }) => {
    // A loop's second pass is no truth of its test, so it asks for a pass rather than a value.
    if (side === 'repeat') return { ask: `Can any input run ${quote(code)} more than once in ${ownerOf(name)}?`, answers: ['yes: add that input', 'no: let it run once'] }
    return { ask: `Can any input make ${quote(code)} ${side} in ${ownerOf(name)}?`, answers: ['yes: add that input', `no: remove what runs when it is ${side}`] }
  },
  tell: ({ function: name, code, replacement }) => {
    // A mutant replacing its code with nothing deletes it, so the question names the removal rather than an empty fence.
    if (!replacement) return { ask: `Can any input tell ${quote(code)} from its removal in ${ownerOf(name)}?`, answers: ['yes: add that input', 'no: remove it'] }
    return { ask: `Can any input tell ${quote(code)} from ${quote(replacement)} in ${ownerOf(name)}?`, answers: ['yes: add that input', `no: use ${quote(replacement)}`] }
  },
  test: ({ code }) => ({ ask: `Every change ${quote(code)} catches, a kept test also catches, and it is nowhere the only test. Remove it?`, answers: ['yes: remove it', 'no: keep it with `{ meta: { keeps: <reason> } }`'] }),
  // A file names itself, where an export or a function is named in its file.
  // A removal that leaves imports unread names them, so removing them together compiles.
  unused: ({ file, code, replacement: alongside }) => {
    const what = code === file ? quote(file) : `${quote(code)} in ${quote(file)}`
    const removal = alongside ? `Remove it and its import of ${alongside.split(', ').map(quote).join(', ')}?` : 'Remove it?'
    return { ask: `Nothing reaches ${what} from the entries or tests. ${removal}`, answers: ['yes: remove it', 'no: add it to the entries or a test'] }
  },
  unexport: ({ file, code }) => ({ ask: `Only ${quote(file)} itself reads ${quote(code)}. Unexport it?`, answers: ['yes: drop its `export`', 'no: import it where it is needed, or add a test that does'] }),
  // A shared test file is never removed whole: the tests reaching only this code go with it, and those also reaching live code drop their use of it.
  testonly: ({ file, code, replacement }) => {
    const [only = '', shared = '', unnamed = ''] = replacement.split('\0')
    const listed = (tests: string): string => tests.split('\n').filter(Boolean).map(quote).join(', ')
    const removal = only ? `the tests, hooks and groups that reach only it (${listed(only)})` : 'its import in the tests'
    const dropping = shared ? `, dropping it from ${listed(shared)}` : ''
    // A test crush cannot name, as an `each` row, still reaches the code, so its file is named rather than left out.
    const unnamedNote = unnamed ? ` Tests crush could not name call it: ${listed(unnamed)}.` : ''
    return {
      ask: `Only tests reach ${code === file ? quote(file) : `${quote(code)} in ${quote(file)}`}. Remove it and ${removal}${dropping}, or add it to the entries?${unnamedNote}`,
      answers: ['yes: remove it and the tests, hooks and groups that reach only it', 'no: add it to the entries'],
    }
  },
  untested: ({ file, code }) => ({ ask: `No test reads the pattern ${quote(code)} in ${quote(file)}. Test it?`, answers: ['yes: add a test that reads it', 'no: drop its `export`'] }),
  // A finding names the input that failed and what it failed, a throw site or a property, since a varied seed made it; findingQuestionsOf names the plugin that found it.
  finding: ({ function: name, code, replacement: input }) => ({
    ask: `A plugin called ${ownerOf(name)} with ${quote(input)} and it failed ${quote(code)}, which no test covers. Is that input one a caller can send?`,
    answers: ['yes: fix the code, with a test that fails before the fix, then run the plugin again', 'no: refuse the input where it enters with a parse or guard, or justify it'],
  }),
  behavior: ({ function: name, code }) => ({ ask: `What should ${ownerOf(name)} give at ${quote(code)}?`, answers: ['yes: add a case answering this question with its output', 'no: remove that outcome'] }),
  'no-split': ({ function: name, code }) => ({
    ask: `Both recorded sides of ${quote(code)} in ${ownerOf(name)} give the same result. Can any input make them differ?`,
    answers: ['yes: add a test with an input that makes them differ', 'no: justify why the sides give the same result'],
  }),
}

// Source snippets can span several lines. Test titles and graph names are identifiers.
const sourceQuestionKinds = new Set<QuestionInput['kind']>(['crush', 'reach', 'side', 'tell', 'matter', 'behavior', 'no-split'])
// Matches a JavaScript line terminator.
const multilinePattern = /[\r\n\u2028\u2029]/

// One question per open item, numbered by occurrence of the same code in one function.
const idsOf = (items: QuestionInput[]): string[] => {
  const seen = new Map<string, number>()
  return items.map(({ kind, file, function: owner, code: source }) => {
    let code = source
    if (sourceQuestionKinds.has(kind) && multilinePattern.test(source)) code = owner && !multilinePattern.test(owner) ? owner : '{…}'
    const key = JSON.stringify([kind, file, owner, code])
    const occurrence = seen.get(key) ?? 0
    seen.set(key, occurrence + 1)
    return [kind, file, owner, String(occurrence), code].map((field) => field.replaceAll('%', '%25').replaceAll('|', '%7C')).join('|')
  })
}

export const questionsOf = (items: (QuestionInput & { kind: Worded })[]): QuestionOutput[] => {
  const ids = idsOf(items)
  return items.map((item, index) => ({ id: itemAt(ids, index), kind: item.kind, ...wordings[item.kind](item) }))
}

// One judged site as questions read it: what kind of site it is, where it sits, the code it changes, and how judging left it.
// A crush's side names the fork side it removes, `true` or `false` for a test, empty for any other site, its point the fork's point and its crush the crush's name, both empty for a mutant.
// Its start tells apart the same code written twice in one function, which would otherwise share a span.
export type JudgedSite = {
  key: string
  kind: 'crush' | 'tell'
  // The mutator a tell site comes from, empty for a crush.
  mutator: string
  file: string
  owner: string
  code: string
  replacement: string
  side: string
  start: number
  line: number
  status: 'caught' | 'survived' | 'unjudged' | 'unreached'
  point: string
  crush: string
  edits?: readonly { start: number; end: number; text?: string }[]
  forcedEffect?: { code: string; kind: 'short' | 'logicalAssign'; always: boolean }
}

const crushWordingOf = ({ crush, code, owner, side, forcedEffect }: JudgedSite): Pick<QuestionOutput, 'ask' | 'answers'> | undefined => {
  const named = quote(code)
  const where = ownerOf(owner)
  const forced = side === 'false' ? 'true' : 'false'
  switch (crush) {
    case 'loop-once':
      return { ask: `Does any input need a second pass through the loop on ${named} in ${where}?`, answers: ['yes: add that input', 'no: limit the loop to one pass'] }
    case 'force-fork': {
      if (forcedEffect) {
        const { code: expression, kind, always } = forcedEffect
        const frequency = always ? 'always' : 'never'
        const what = `${quote(expression)} in ${where} ${frequency}`
        if (kind === 'logicalAssign') return { ask: `Can any input tell if ${what} writes?`, answers: ['yes: add that input', always ? 'no: always assign' : 'no: omit the write'] }
        return { ask: `Can any input tell if ${what} evaluates its right operand?`, answers: ['yes: add that input', `no: ${frequency} evaluate the right operand`] }
      }

      return { ask: `Can any input tell when ${named} is always ${forced} in ${where}?`, answers: ['yes: add that input', `no: treat it as always ${forced}`] }
    }
    case 'callback':
      return { ask: `Can any input tell when the callback with body ${named} in ${where} always returns ${forced}?`, answers: ['yes: add that input', `no: always return ${forced}`] }
    case 'default-value':
      return { ask: `Can any input tell when ${named} has no default in ${where}?`, answers: ['yes: add that input', 'no: drop the default'] }
    case 'optional-chain':
      return side === 'true'
        ? { ask: `Can any input tell when ${named} in ${where} always continues the chain?`, answers: ['yes: add that input', 'no: make the link non-optional'] }
        : { ask: `Can any input tell when ${named} in ${where} always short-circuits?`, answers: ['yes: add that input', 'no: always short-circuit the chain'] }
    default:
      return undefined
  }
}

// A question with the sites it asks about and the line it sits on, for a reader.
export type Asked = QuestionOutput & { sites: string[]; file: string; line: number }

// The span a site sits on, the code at one place in its file.
const spanOf = ({ file, start, code }: JudgedSite): string => JSON.stringify([file, start, code])

// No named function, none entered and no fork point taken.
const noFunctions: Functions = { named: new Set(), enteredBy: new Map(), taken: new Set() }

// The questions the sites could ask, those they ask, and by each call question's id the tests that entered the function it asks of.
type SiteQuestions = { all: Asked[]; open: Asked[]; openWith: (justified: ReadonlySet<string>) => Asked[]; enteredFor: Map<string, ReadonlySet<string>> }

// Every question each site could ask, ids built over all sites whatever their status, so closing one question never moves another's id; then the open ones.
// A survived crush asks whether to crush it, a survived mutant whether any input tells it apart, and unreached code asks once per span whether any input runs it.
// A held crush asks nothing, since a test fails with it forced alongside the others.
// A span ran once a site on it was reached, or once a test took a loop's fork point, whose first pass no loop-once crush rides.
export const siteQuestionsOf = (sites: JudgedSite[], held: ReadonlySet<string> = new Set(), takenPoints: ReadonlySet<string> = new Set(), functions: Functions = noFunctions): SiteQuestions => {
  // An outcome asks what its function should give, and numbers apart from tell questions, so adding outcomes moves no other question's id.
  const kindOf = (site: JudgedSite): 'crush' | 'tell' | 'behavior' => (site.mutator === outcomeMutatorName ? 'behavior' : site.kind)
  const asking = sites.map((site) => ({ kind: kindOf(site), file: site.file, function: site.owner, code: site.code, replacement: site.replacement }))
  const own = questionsOf(asking).map((question, index) => {
    const site = itemAt(sites, index)
    return Object.assign(question, site.kind === 'crush' ? crushWordingOf(site) : undefined, { sites: [site.key], file: site.file, line: site.line })
  })
  // A fork side no test takes asks for that side, where the rest of its code ran; it asks nothing of its own when nothing on its span ran, which the reach question covers.
  // Only a crush names a side, a mutant's being empty.
  const sideSites = sites.flatMap((site, index) => (site.side && site.side !== 'repeat' ? [{ site, item: itemAt(asking, index) }] : []))
  const side = questionsOf(sideSites.map(({ site, item }) => ({ ...item, kind: 'side' as const, replacement: site.side }))).map((question, index) => {
    const { site } = itemAt(sideSites, index)
    return Object.assign(question, { sites: [site.key], file: site.file, line: site.line })
  })
  const reachBySpan = new Map<string, { item: QuestionInput & { kind: 'reach' }; sites: JudgedSite[]; line: number }>()
  for (const [index, site] of sites.entries()) {
    const span = spanOf(site)
    const kept = reachBySpan.get(span) ?? { item: { ...itemAt(asking, index), kind: 'reach' as const, replacement: '' }, sites: [], line: site.line }
    kept.sites.push(site)
    reachBySpan.set(span, kept)
  }

  const spans = [...reachBySpan.values()]
  const reach = questionsOf(spans.map(({ item }) => item)).map((question, index) => {
    const span = itemAt(spans, index)
    return Object.assign(question, { sites: span.sites.map(({ key }) => key), file: span.item.file, line: span.line })
  })
  // A loop's first pass, and a dropped operand taken either way, ran code no crush on the span rides; a forced fork's point is its whole test, which proves no side.
  const isPointProof = (site: JudgedSite): boolean => (site.side === 'repeat' || site.crush === 'drop-operand') && takenPoints.has(site.point)
  const ranSpans = new Set(sites.filter((site) => site.status !== 'unreached' || isPointProof(site)).map(spanOf))
  const isOpenOwn = (site: JudgedSite): boolean => site.status === 'survived' && !held.has(site.key)
  const isOpenSide = (site: JudgedSite): boolean => site.status === 'unreached' && ranSpans.has(spanOf(site))
  const isOpenReach = (site: JudgedSite): boolean => site.status === 'unreached' && !(site.side && ranSpans.has(spanOf(site)))
  const isAsked = [...own.map((_, index) => isOpenOwn(itemAt(sites, index))), ...side.map((_, index) => isOpenSide(itemAt(sideSites, index).site)), ...reach.map((_, index) => itemAt(spans, index).sites.some(isOpenReach))]
  const calls = callQuestionsOf(sites, functions, (site) => site.status !== 'unreached' || functions.taken.has(site.point))
  const matters = matterQuestionsOf(sites)
  const byKey = new Map(sites.map((site) => [site.key, site]))
  const siteAt = (key: string): JudgedSite => entryAt(byKey, key, `the site ${key}`)
  // One question stands for several: code in an uncalled function asks only its call question, code inside a longer span no test reached asks only that span's, and an expression surviving forced both ways asks only whether it matters.
  // A site is checked only against its own file's dead spans in its own function or one holding it, so a project's many files never multiply the check.
  const deadIn = Map.groupBy(
    sites.filter((site) => site.status === 'unreached' && !ranSpans.has(spanOf(site))),
    ({ file }) => file,
  )
  const endOf = (site: JudgedSite): number => site.start + site.code.length
  const isHeldBy = (site: JudgedSite, span: JudgedSite): boolean => site.owner === span.owner || site.owner.startsWith(`${span.owner}.`)
  const isInDead = (site: JudgedSite): boolean => (deadIn.get(site.file) ?? []).some((span) => span.code.length > site.code.length && span.start <= site.start && endOf(site) <= endOf(span) && isHeldBy(site, span))
  const covered = new Set(calls.open.flatMap(({ sites: keys }) => keys))
  const matterKeys = new Set(matters.open.flatMap(({ sites: keys }) => keys))
  const isFolded = (question: Asked): boolean => question.sites.every((key) => covered.has(key) || isInDead(siteAt(key)) || matterKeys.has(key))
  // Two questions asking the very same thing of one span, as two mutators making one edit do, are one question naming both sites, whatever either's status, so its id and sites hold as either closes.
  const merged = new Map<string, { question: Asked; isOpen: boolean }>()
  for (const [index, question] of [...own, ...side, ...reach].entries()) {
    const isOpen = itemAt(isAsked, index) && !isFolded(question)
    const key = JSON.stringify([question.kind, question.ask, question.file, siteAt(itemAt(question.sites, 0)).start])
    const kept = merged.get(key)
    if (!kept) {
      merged.set(key, { question: { ...question, sites: [...question.sites] }, isOpen })
      continue
    }

    kept.question.sites.push(...question.sites)
    kept.isOpen ||= isOpen
  }

  const asked = [...merged.values()]
  const all = [...asked.map(({ question }) => question), ...calls.all, ...matters.all]
  const open = [...calls.open, ...asked.filter(({ isOpen }) => isOpen).map(({ question }) => question), ...matters.open]
  // Planned operand sites identify the test's operands. The force-fork edit identifies the text its dead side would remove.
  const operands = new Set(sites.filter(({ crush }) => crush === 'drop-operand').map(spanOf))
  const linkStarts = new Map(sites.filter(({ crush, code }) => crush === 'optional-chain' && code === '?.').map(({ point, start }) => [point, start]))
  const openWith = (justified: ReadonlySet<string>): Asked[] => {
    const forks = Map.groupBy(
      open.filter(({ kind, id }) => (kind === 'side' || kind === 'crush') && !justified.has(id)).flatMap(({ sites: keys }) => keys.map(siteAt).filter(({ crush }) => crush === 'force-fork')),
      ({ file }) => file,
    )
    const forkCovers = (site: JudgedSite): boolean => {
      const span = spanOf(site)
      return (forks.get(site.file) ?? []).some((fork) => {
        const isTested = site.kind === 'tell' && (span === spanOf(fork) || (operands.has(span) && fork.start <= site.start && endOf(site) <= endOf(fork)))
        const isDeadSide = fork.status === 'unreached' && site.status === 'unreached' && fork.edits?.some(({ start, end }) => start <= site.start && endOf(site) <= end)
        return isTested || isDeadSide
      })
    }
    // A site goes with an open removal where one of its edits spans the site past the code the edit keeps. Limiting a loop to one pass takes no code away.
    // Two removals of one span, or of one decision, are different answers about the same code, so neither stands for the other.
    const removals = Map.groupBy(
      open.filter(({ kind, id }) => kind === 'crush' && !justified.has(id)).flatMap(({ sites: keys }) => keys.map(siteAt).filter((site) => isOpenOwn(site) && site.crush !== 'loop-once')),
      ({ file }) => file,
    )
    // Where the code an edit leaves standing ends: a dropped default keeps its binding, which opens its span, and a chain forced absent whose object does more than read keeps all before the link's `?.`, where the link's other site starts.
    const keptEndOf = ({ crush, point }: JudgedSite, { start, text = '' }: { start: number; text?: string }): number => {
      if (crush === 'default-value') return start + text.length
      return crush === 'optional-chain' && text.includes('void ') ? (linkStarts.get(point) ?? start) : start
    }
    const goesWithRemoval = (site: JudgedSite): boolean =>
      (removals.get(site.file) ?? []).some((removal) => {
        if (site.kind === 'crush' && (site.point === removal.point || spanOf(site) === spanOf(removal))) return false
        return removal.edits?.some((edit) => edit.start <= site.start && endOf(site) <= edit.end && endOf(site) > keptEndOf(removal, edit))
      })
    return open.filter((question) => {
      const { kind, sites: keys } = question
      if (keys.every((key) => goesWithRemoval(siteAt(key)))) return false
      return (kind !== 'tell' && kind !== 'behavior' && kind !== 'reach' && kind !== 'matter') || !keys.every((key) => forkCovers(siteAt(key)))
    })
  }
  return { all, open: openWith(new Set()), openWith, enteredFor: calls.entering }
}

// The plan's named functions and the tests that entered them by unit key, plus the fork points those tests took a side of.
// Only a test whose baseline and unforced rerun passed counts, as any other shows nothing of what the code does.
export type Functions = { named: ReadonlySet<string>; enteredBy: ReadonlyMap<string, ReadonlySet<string>>; taken: ReadonlySet<string> }

// The functions holding an owner, outermost first: each prefix of its path that names a function, and the owner itself, since a class in the path holds a method without calling it.
const holdersOf = (file: string, owner: string, named: ReadonlySet<string>): string[] => {
  const parts = owner.split('.')
  return parts.map((_, at) => parts.slice(0, at + 1).join('.')).filter((name) => name === owner || named.has(unitKeyOf(file, name)))
}

// A call question for every function holding a site, naming every site it holds, those of the functions it makes included, ids built over all of them so closing one never moves another's; then the ones it asks, each the outermost function no test entered.
// A function was entered once a baseline entered it, or once any site in it, or in a function it makes, was reached or a test took a fork point there.
// A site at the module's top level sits in no function, so it is never folded into a call question.
// Each test that entered a function reaches what its call question asks, though one returning first reaches none of its sites, so the tests entering it are kept by the question's id alone, never as reaching its sites, which other questions ask of.
const callQuestionsOf = (sites: JudgedSite[], { named, enteredBy }: Functions, hasRun: (site: JudgedSite) => boolean): { all: Asked[]; open: Asked[]; entering: Map<string, ReadonlySet<string>> } => {
  const byHolder = Map.groupBy(
    sites.filter(({ owner }) => owner).flatMap((site) => holdersOf(site.file, site.owner, named).map((holder) => ({ holder, site }))),
    ({ site, holder }) => JSON.stringify([site.file, holder]),
  )
  const groups = [...byHolder.values()]
  const all = questionsOf(groups.map((group) => ({ kind: 'call' as const, file: itemAt(group, 0).site.file, function: itemAt(group, 0).holder, code: itemAt(group, 0).holder, replacement: '' }))).map((question, index) => {
    const group = itemAt(groups, index)
    return Object.assign(question, { sites: group.map(({ site }) => site.key), file: itemAt(group, 0).site.file, line: Math.min(...group.map(({ site }) => site.line)) })
  })
  const isEntered = (group: { holder: string; site: JudgedSite }[]): boolean => {
    const { site, holder } = itemAt(group, 0)
    return enteredBy.has(unitKeyOf(site.file, holder)) || group.some((each) => hasRun(each.site))
  }
  const entering = new Map(
    groups.flatMap((group, index) => {
      const { site, holder } = itemAt(group, 0)
      const tests = enteredBy.get(unitKeyOf(site.file, holder))
      return tests ? [[itemAt(all, index).id, tests] as const] : []
    }),
  )

  const uncalled = new Set([...byHolder.keys()].filter((_, index) => !isEntered(itemAt(groups, index))))
  // A function is asked of only when no function holding it is, so the outermost uncalled one asks for all inside it.
  const isAskedAt = (index: number): boolean => {
    const { site, holder } = itemAt(itemAt(groups, index), 0)
    return holdersOf(site.file, holder, named).every((name) => uncalled.has(JSON.stringify([site.file, name])) === (name === holder))
  }
  return { all, open: all.filter((_, index) => isAskedAt(index)), entering }
}

// A matter question for every expression with ConditionalExpression mutants forcing it both true and false, ids built over all of them; then the ones it asks, both mutants surviving, rather than two tell questions.
const matterQuestionsOf = (sites: JudgedSite[]): { all: Asked[]; open: Asked[] } => {
  const forced = sites.filter(({ mutator, replacement }) => mutator === 'ConditionalExpression' && groupedBooleanReplacements.has(replacement))
  const pairs = [...Map.groupBy(forced, spanOf).values()].filter((group) => new Set(group.map(({ replacement }) => replacement)).size === 2)
  const all = questionsOf(pairs.map((group) => ({ kind: 'matter' as const, file: itemAt(group, 0).file, function: itemAt(group, 0).owner, code: itemAt(group, 0).code, replacement: '' }))).map((question, index) => {
    const group = itemAt(pairs, index)
    return Object.assign(question, { sites: group.map(({ key }) => key), file: itemAt(group, 0).file, line: itemAt(group, 0).line })
  })
  return { all, open: all.filter((_, index) => itemAt(pairs, index).every(({ status }) => status === 'survived')) }
}

// The exported patterns the graph asks a test of that an exported function reads on every way to its return, once a passing test's call of it returned.
// Only such a call shows that the read ran: a test may name, load or skip the function, stop it with a throw, or never resume a generator, whose calls the record keeps with their path cut.
export const testedPatternsOf = ({ nodes, edges, certain, calls, passing }: TestedInput): Set<string> => {
  const leadsTo = Map.groupBy(edges, ({ fromKey }) => fromKey)
  const nextOf = (key: string, kind: 'binding' | 'function'): string[] => (leadsTo.get(key) ?? []).map(({ toKey }) => toKey).filter((to) => decodeReachKey(to)?.[0] === kind)
  const returned = new Set(calls.filter(({ outcome, isPathCut, testKey }) => outcome === 'returned' && !isPathCut && passing.has(testKey)).map((call) => call.exportKey))
  const functions = new Set(
    [...returned].flatMap((unit) => {
      const exported = exportKey(...unitFieldsOf(unit))
      return [exported, ...nextOf(exported, 'binding')].flatMap((key) => nextOf(key, 'function'))
    }),
  )
  const read = new Set(certain.filter(({ from }) => functions.has(from)).map(({ to }) => to))
  return new Set(nodes.filter(({ key, ask }) => ask === 'test' && nextOf(key, 'binding').some((binding) => read.has(binding))).map(({ key }) => key))
}

// The graph, the reads its functions make whenever they return, the calls the record kept, and the keys of the tests that passed.
type TestedInput = { nodes: ReachNodeOutput[]; edges: ReachEdgeOutput[]; certain: OwnRead[]; calls: Pick<ExportCallOutput, 'exportKey' | 'testKey' | 'outcome' | 'isPathCut'>[]; passing: ReadonlySet<string> }

// The question kind each of the graph's asks raises.
const askKinds = { remove: 'unused', unexport: 'unexport', test: 'untested', tests: 'testonly' } as const

// Every question the whole-project graph could ask of a file, an export or a binding, ids built over all of them so closing one never moves another's; then the ones it asks, none of a pattern a test runs already.
export const unusedQuestionsOf = (nodes: ReachNodeOutput[], testedPatterns: ReadonlySet<string> = new Set()): { all: Asked[]; open: Asked[] } => {
  const named = nodes.filter(({ kind, name }) => kind !== 'function' && name !== '*')
  const asks = Object.entries(askKinds).map(([ask, kind]) => {
    // A test-only question carries the tests that go with its code and those that only drop it, apart by a NUL, which no test title holds.
    const replacementOf = (node: ReachNodeOutput): string => (kind === 'testonly' ? `${node.onlyTests}\0${node.sharedTests}\0${node.unnamedTests}` : node.alongside)
    const all = questionsOf(named.map((node) => ({ kind, file: node.file, function: '', code: node.name, replacement: replacementOf(node) }))).map((question, index) => {
      const node = itemAt(named, index)
      return Object.assign(question, { sites: [node.key], file: node.file, line: node.line })
    })
    const askedKeys = new Set(named.filter((node) => node.ask === ask && !testedPatterns.has(node.key)).map(({ key }) => key))
    return { all, open: all.filter(({ sites }) => sites.some((key) => askedKeys.has(key))) }
  })
  return { all: asks.flatMap(({ all }) => all), open: asks.flatMap(({ open }) => open) }
}

// One finding a plugin saved, as the record keeps it.
export type PluginFinding = { key: string; file: string; line: number; function: string; input: string; plugin: string }

// One question per finding's site, open until its plugin no longer finds it or a justification answers it; a site two targets found is asked once, of the first, naming the plugin that found it.
// Its id names the site alone, never the function that found it, so refreshing which target found a shared site keeps the id an answer names.
export const findingQuestionsOf = (all: readonly PluginFinding[]): Asked[] => {
  const seen = new Set<string>()
  const findings = all.filter(({ key }) => !seen.has(key) && Boolean(seen.add(key)))
  const inputs = findings.map((finding) => ({ kind: 'finding' as const, file: finding.file, function: finding.function, code: finding.key, replacement: finding.input.slice(0, 1024) }))
  const ids = questionsOf(inputs.map((input) => ({ ...input, function: '' })))
  return questionsOf(inputs).map((question, index) => {
    const finding = itemAt(findings, index)
    return Object.assign(question, { id: itemAt(ids, index).id, ask: question.ask.replace(/^A plugin/, finding.plugin), sites: [finding.key], file: finding.file, line: finding.line })
  })
}

type PathFinding = Pick<QuestionInput, 'file' | 'function' | 'code'> & { siteKey: string; line: number; uncompared: number }

export const pathQuestionsOf = (findings: readonly PathFinding[]): Asked[] => {
  return questionsOf(findings.map(({ file, function: name, code }) => ({ kind: 'no-split' as const, file, function: name, code, replacement: '' }))).map((question, index) => {
    const { file, line, siteKey, uncompared } = itemAt(findings, index)
    // A justification resting on calls crush never compared is unproven, so the question says how many it left out.
    const note = `note: ${uncompared} ${uncompared === 1 ? 'call' : 'calls'} passed an argument crush could not copy, so a no rests on calls it never compared`
    const answers = uncompared ? [...question.answers, note] : question.answers
    return Object.assign(question, { file, line, sites: [siteKey], answers })
  })
}

// One call a baseline kept: the export, the test that made it, and the project frame it threw from, if it threw an Error with one.
type CaughtCall = { exportKey: string; testKey: string; thrownAt: string | null }

type CaughtInput = { calls: readonly CaughtCall[]; properties: ReadonlySet<string> }

// Which tests catch each finding's key: a throw finding by a test whose call threw from its site, as a regression test for it does, and a property finding by a test that calls the property.
// Only an export a plugin found failing as a property counts as one, so a test calling a helper of its own file answers nothing.
export const findingCaughtOf = ({ calls, properties }: CaughtInput): Map<string, Set<string>> => {
  const caught = new Map<string, Set<string>>()
  const note = (key: string, test: string): void => {
    caught.set(key, (caught.get(key) ?? new Set()).add(test))
  }
  for (const { exportKey, testKey, thrownAt } of calls) {
    if (thrownAt) note(thrownAt, testKey)
    if (properties.has(exportKey)) note(exportKey, testKey)
  }

  return caught
}

// The question kinds a test answers by reaching what they name, its code or a node of the graph.
// A test-only question is answered in the entries or by removal, never by a test, which reaching it already does.
export const reachingKinds: ReadonlySet<string> = new Set(['reach', 'call', 'side', askKinds.remove, askKinds.unexport, askKinds.test])

// One test's claim to answer a question, as its `meta.answers` names it.
export type Answer = { test: string; id: string }

// What an answer has to show: a test answering a crush or tell question caught one of its sites, one answering a reach, side or graph question reached one, and one answering a call question entered its function or reached one.
export type AnswerProblem = Answer & { problem: string }

// Who caught and reached each site, and by a call question's id who entered its function.
export type AnswerEvidence = { caughtBy: ReadonlyMap<string, ReadonlySet<string>>; reachedBy: ReadonlyMap<string, ReadonlySet<string>>; enteredFor: ReadonlyMap<string, ReadonlySet<string>> }

const evidenceFor = (question: Asked, { caughtBy, reachedBy, enteredFor }: AnswerEvidence): { keys: string[]; testsByKey: ReadonlyMap<string, ReadonlySet<string>> } => {
  if (question.kind === 'call') return { keys: [question.id], testsByKey: enteredFor }
  return { keys: question.sites, testsByKey: reachingKinds.has(question.kind) ? reachedBy : caughtBy }
}

export const answerProblemsOf = (answers: Answer[], all: Asked[], evidence: AnswerEvidence): AnswerProblem[] => {
  const byId = new Map(all.map((question) => [question.id, question]))
  return answers.flatMap((answer): AnswerProblem[] => {
    const question = byId.get(answer.id)
    if (!question) return [{ ...answer, problem: 'names no question crush asks, so remove this meta.answers declaration' }]
    const { keys, testsByKey } = evidenceFor(question, evidence)
    if (keys.some((key) => testsByKey.get(key)?.has(answer.test))) return []
    const isReaching = reachingKinds.has(question.kind)
    return [{ ...answer, problem: isReaching ? 'does not reach the code it answers for' : 'does not catch the change it answers for' }]
  })
}

type NamedTest = TestName & { file: string }

export const testTitleOf = ({ title, occurrence }: TestName): string => (occurrence ? `${title} #${occurrence + 1}` : title)

// Offer answers the validator accepts.
export const answerChoicesOf = (tests: ReadonlySet<string>, all: Asked[], evidence: AnswerEvidence): Map<string, string[]> => {
  const byTest = new Map<string, string[]>()
  for (const question of all) {
    const { keys, testsByKey } = evidenceFor(question, evidence)
    const eligible = new Set<string>()
    for (const key of keys) {
      for (const test of testsByKey.get(key) ?? []) if (tests.has(test)) eligible.add(test)
    }

    if (!eligible.size) continue
    const choice = quote(`answers: ${JSON.stringify(question.id)}`)
    for (const test of eligible) {
      const choices = byTest.get(test) ?? ["Write one of these in the test's meta, then record again."]
      choices.push(choice)
      byTest.set(test, choices)
    }
  }

  return byTest
}

// One question per test that holds nothing up, its id built from the test file, its describe groups and its title, as a site question's from its file, function and code.
export const testQuestionsOf = (removable: Removable[], names: ReadonlyMap<string, NamedTest>): QuestionOutput[] => {
  const questions = questionsOf([...names.values()].map((name) => ({ kind: 'test' as const, file: name.file, function: name.groups.join(' > '), code: testTitleOf(name), replacement: '' })))
  const byKey = new Map([...names.keys()].map((key, index) => [key, itemAt(questions, index)]))
  const titleOf = (key: string): string => testTitleOf(entryAt(names, key, `the name of test ${key}`))
  return removable.map(({ key, firsts, backups }) => {
    const question = entryAt(byKey, key, `the question for test ${key}`)
    if (!firsts) return { ...question, ask: `${quote(titleOf(key))} catches no change first and is nowhere the only test. Remove it?` }
    const also = backups.map(({ key, count }) => `${quote(titleOf(key))} (${count})`).join(', ')
    return { ...question, ask: `${question.ask}\n   catches ${firsts} changes first, also caught by ${also}` }
  })
}

// A passing test's measured steps, with the count and reason its `{ meta: { steps, stepsReason } }` states.
export type Counted = NamedTest & { key: string; steps: number; statedSteps: number | null; stepsReason: string | null; outside: string[]; isSteady: boolean }

const medianOf = (values: number[]): number => {
  const sorted = values.toSorted((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  // An odd count's middle value stands alone, and an even count's two middle values average.
  const center = sorted.slice(sorted.length % 2 ? middle : middle - 1, middle + 1)
  return center.reduce((total, each) => total + each, 0) / center.length
}

const written = (steps: number): string => `yes: write \`steps: ${steps}\` in the test's meta, then record again`

// A test's question as its case names it, `count` for its stated count and `heavy` for its weight against its file, so one closing never moves the other's id.
type StepsAsked = { key: string; ask: string; answers: string[]; topic: 'count' | 'heavy' }

// A count question asks of the stated count, grown, then fallen, then missing.
const countQuestionsOf = (tests: Counted[]): StepsAsked[] => {
  const grew: StepsAsked[] = []
  const fell: StepsAsked[] = []
  const missing: StepsAsked[] = []
  const unsteady: StepsAsked[] = []
  for (const test of tests) {
    const { key, steps, statedSteps, outside, isSteady } = test
    const name = quote(testTitleOf(test))
    // A count two runs with nothing forced disagree on holds on no run, so the test is asked to steady its work rather than whether the count grew or fell.
    if (!isSteady) {
      unsteady.push({
        key,
        topic: 'count',
        ask: `${name} does different work on two runs with nothing forced, so its count of steps is unsteady. Can it do the same work on every run?`,
        answers: ['yes: make it do the same work on every run, as by resetting state it keeps between calls, then record again', 'no: leave its steps unstated, since no count holds across runs'],
      })
    } else if (statedSteps === null) {
      missing.push({ key, topic: 'count', ask: `${name} took ${steps} steps and its test states no count. Is that the work it needs?`, answers: [written(steps), `no: make the code ${name} runs do less work`] })
    } else if (steps > statedSteps) {
      grew.push({ key, topic: 'count', ask: `${name} took ${steps} steps, its test states ${statedSteps}. Should it take more?`, answers: [written(steps), 'no: make the code do less work, back to its stated steps'] })
    } else if (steps < statedSteps && outside.length) {
      // Work moved into a file crush leaves uninstrumented takes no steps there, so a fall beside one asks whether it moved.
      fell.push({
        key,
        topic: 'count',
        ask: `${name} took ${steps} steps, its test states ${statedSteps}, and it reaches ${outside.map(quote).join(', ')}, where no step counts. Did the work move there rather than shrink?`,
        answers: ['yes: move that work into a file crush instruments, then state the count in the test', `no: write \`steps: ${steps}\` in the test's meta, then record again`],
      })
    } else if (steps < statedSteps) {
      fell.push({ key, topic: 'count', ask: `${name} took ${steps} steps, its test states ${statedSteps}. Should it take fewer?`, answers: [written(steps), 'no: find where the work went, as into a file crush leaves uninstrumented'] })
    }
  }

  return [...grew, ...fell, ...missing, ...unsteady]
}

const heavyQuestionsOf = (tests: Counted[]): StepsAsked[] => {
  return [...Map.groupBy(tests, ({ file }) => file).values()].flatMap((group) => {
    const middle = medianOf(group.map(({ steps }) => steps))
    return group
      .filter(({ steps, statedSteps, stepsReason }) => steps > stepLimitFloor && steps > middle * stepLimitFactor && !(stepsReason && statedSteps === steps))
      .map((test): StepsAsked => {
        const { key, steps } = test
        const name = quote(testTitleOf(test))
        return {
          key,
          topic: 'heavy',
          ask: `${name} takes ${steps.toLocaleString('en-US')} steps, more than ${stepLimitFactor} times its file's median of ${middle.toLocaleString('en-US')}. Is its input or code larger than it needs?`,
          answers: ['yes: shrink the input or simplify the code, then record again', `no: write \`steps: ${steps}\` and \`stepsReason\` in the test's meta, then record again`],
        }
      })
  })
}

// Matches a generated folder in a path, whose tests no agent writes.
export const generatedFolderPattern = /(^|\/)generated\//

// A test's stated count against the steps it took, a fork test's pass each, then each test far heavier than the rest of its file.
export const stepsQuestionsOf = (counted: Counted[]): QuestionOutput[] => {
  const tests = counted.filter(({ file }) => !generatedFolderPattern.test(file))
  const asked = [...countQuestionsOf(tests), ...heavyQuestionsOf(tests)]
  const idsFor = (topic: StepsAsked['topic']): Map<string, string> => {
    const ids = idsOf(tests.map((test) => ({ kind: 'steps', file: test.file, function: test.groups.join(' > '), code: `${testTitleOf(test)}|${topic}`, replacement: '' })))
    return new Map(tests.map(({ key }, index) => [key, itemAt(ids, index)]))
  }

  const ids = { count: idsFor('count'), heavy: idsFor('heavy') }
  return asked.map(({ key, topic, ask, answers }) => ({ id: entryAt(ids[topic], key, `the steps question for test ${key}`), kind: 'steps', ask, answers }))
}
