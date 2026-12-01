import { type Faults, heldOr } from '../../../utils/faults.ts'
import {
  add,
  addAll,
  takeAll,
  clear,
  emptyFork,
  type Fork,
  type Ids,
  flattenUnused,
  headOf,
  isEmpty,
  isReachable,
  leavingFork,
  makeDisconnected,
  makeNext,
  makeUnreachable,
  newNext,
  nextId,
  noFork,
  noSegments,
  type PathSegment,
  replaceHead,
  rootFork,
  rootSegment,
  segmentAt,
  someReachable,
} from './segments.ts'

type Break = { upper: Break | null; breakable: boolean; label: string | null; broken: Fork }

type Chain = { upper: Chain | null; choices: number }

export type ChoiceKind = '&&' | '||' | '??' | 'test' | 'loop'

type Choice = { upper: Choice | null; kind: ChoiceKind; isForkingAsResult: boolean; true: Fork; false: Fork; nullish: Fork; processed: boolean }

export type LoopType = 'WhileStatement' | 'DoWhileStatement' | 'ForStatement' | 'ForInStatement' | 'ForOfStatement'

// Every loop kind's bookkeeping in one shape, each kind reading only its own fields, as ESLint's five loop contexts.
type Loop = {
  upper: Loop | null
  type: LoopType
  label: string | null
  broken: Fork
  test: boolean | undefined
  continueDestination: PathSegment[] | null
  continued: Fork
  entry: PathSegment[] | null
  endOfInit: PathSegment[] | null
  testSegments: PathSegment[] | null
  endOfTest: PathSegment[] | null
  update: PathSegment[] | null
  endOfUpdate: PathSegment[] | null
  previous: PathSegment[] | null
  left: PathSegment[] | null
  endOfLeft: PathSegment[] | null
}

type Switch = {
  upper: Switch | null
  hasCase: boolean
  defaultSegments: PathSegment[]
  defaultBody: PathSegment[] | null
  foundEmptyDefault: boolean
  lastIsDefault: boolean
  forks: number
}

type Try = {
  upper: Try | null
  hasFinalizer: boolean
  position: 'try' | 'catch' | 'finally'
  returned: Fork
  thrown: Fork
  lastOfTryIsReachable: boolean
  lastOfCatchIsReachable: boolean
}

// One code path's state as the walk moves through it, as ESLint's CodePathState.
export type State = {
  ids: Ids
  faults: Faults
  onLooped: (from: PathSegment, to: PathSegment) => void
  fork: Fork
  choice: Choice | null
  switch: Switch | null
  try: Try | null
  loop: Loop | null
  break: Break | null
  chain: Chain | null
  current: PathSegment[]
  initial: PathSegment
  final: PathSegment[]
  returned: PathSegment[]
  thrown: PathSegment[]
}

export const stateOf = (ids: Ids, faults: Faults, onLooped: State['onLooped']): State => {
  const initial = rootSegment(ids)
  const fork = rootFork(ids, faults, initial)
  return {
    ids,
    faults,
    onLooped,
    fork,
    choice: null,
    switch: null,
    try: null,
    loop: null,
    break: null,
    chain: null,
    current: [],
    initial,
    final: [],
    returned: [],
    thrown: [],
  }
}

// What a walk goes on with once a bug left nothing open, and whose answer is dropped for the error kept.
const noChoice: Choice = { upper: null, kind: 'test', isForkingAsResult: false, true: noFork, false: noFork, nullish: noFork, processed: false }

const noChain: Chain = { upper: null, choices: 0 }

const noBreak: Break = { upper: null, breakable: true, label: null, broken: noFork }

const noSwitch: Switch = { upper: null, hasCase: false, defaultSegments: [], defaultBody: null, foundEmptyDefault: false, lastIsDefault: false, forks: 0 }

const noTry: Try = { upper: null, hasFinalizer: false, position: 'try', returned: noFork, thrown: noFork, lastOfTryIsReachable: false, lastOfCatchIsReachable: false }

const noLoop: Loop = {
  upper: null,
  type: 'ForOfStatement',
  label: null,
  broken: noFork,
  test: undefined,
  continueDestination: null,
  continued: noFork,
  entry: null,
  endOfInit: null,
  testSegments: null,
  endOfTest: null,
  update: null,
  endOfUpdate: null,
  previous: null,
  left: null,
  endOfLeft: null,
}

const choiceIn = (state: State): Choice => heldOr(state.faults, state.choice, noChoice, 'choice open')

const chainIn = (state: State): Chain => heldOr(state.faults, state.chain, noChain, 'chain open')

const breakIn = (state: State): Break => heldOr(state.faults, state.break, noBreak, 'break context open')

const loopIn = (state: State): Loop => heldOr(state.faults, state.loop, noLoop, 'loop open')

const switchIn = (state: State): Switch => heldOr(state.faults, state.switch, noSwitch, 'switch open')

const tryIn = (state: State): Try => heldOr(state.faults, state.try, noTry, 'try open')

// The fork the current one opened in.
const upperFork = (state: State): Fork => heldOr(state.faults, state.fork.upper, noFork, 'fork around the current one')

// The segments a loop's earlier part left for a later one.
const segmentsIn = (state: State, segments: PathSegment[] | null): PathSegment[] => heldOr(state.faults, segments, noSegments, 'segments of a loop part')

// A segment ending the path is kept once in `final`, whether it returns, throws or both.
const addEnding = (state: State, ending: 'returned' | 'thrown', segments: PathSegment[]): void => {
  const others = ending === 'returned' ? state.thrown : state.returned
  for (const segment of segments) {
    state[ending].push(segment)
    if (!others.includes(segment)) state.final.push(segment)
  }
}

// Only a loop's nearest label names it, so `continue a` in `a: b: while (c) continue a` finds no loop.
const continueContextOf = (state: State, label: string | null): Loop | null => {
  if (!label) return state.loop
  for (let context = state.loop; context; context = context.upper) {
    if (context.label === label) return context
  }

  return null
}

const breakContextOf = (state: State, label: string | null): Break | null => {
  for (let context = state.break; context; context = context.upper) {
    if (label ? context.label === label : context.breakable) return context
  }

  return null
}

// A `return` inside a try with a `finally` goes through the `finally` first, else it ends the path.
const addReturned = (state: State, segments: PathSegment[]): void => {
  for (let context = state.try; context; context = context.upper) {
    if (context.hasFinalizer && context.position !== 'finally') return add(context.returned, segments)
  }

  addEnding(state, 'returned', segments)
}

// A throw inside a try goes to its catch, one inside a catch with a `finally` to the `finally`, else it ends the path.
const throwContextOf = (state: State): Try | null => {
  for (let context = state.try; context; context = context.upper) {
    if (context.position === 'try' || (context.hasFinalizer && context.position === 'catch')) return context
  }

  return null
}

const addThrown = (state: State, segments: PathSegment[]): void => {
  const context = throwContextOf(state)
  if (context) add(context.thrown, segments)
  else addEnding(state, 'thrown', segments)
}

const remove = (segments: PathSegment[], segment: PathSegment): void => {
  segments.splice(segments.indexOf(segment), 1)
}

const disconnect = (state: State, previous: PathSegment[], next: PathSegment[]): void => {
  for (const [index, from] of previous.entries()) {
    const to = segmentAt(state.faults, next, index)
    remove(from.allNext, to)
    remove(to.allPrevious, from)
  }
}

const makeLooped = (state: State, unflattenedFrom: PathSegment[], unflattenedTo: PathSegment[]): void => {
  const fromSegments = flattenUnused(unflattenedFrom)
  const toSegments = flattenUnused(unflattenedTo)
  // Only as many pairs as the shorter list holds are linked, as ESLint links them.
  for (const [index, from] of fromSegments.slice(0, toSegments.length).entries()) {
    const to = segmentAt(state.faults, toSegments, index)
    from.allNext.push(to)
    to.allPrevious.push(from)
    state.onLooped(from, to)
  }
}

const settleChoice = (choice: Choice, head: PathSegment[]): void => {
  if (choice.processed) return
  add(choice.true, head)
  add(choice.false, head)
  add(choice.nullish, head)
}

const finalizeForTest = (loop: Loop, choice: Choice, head: PathSegment[]): void => {
  settleChoice(choice, head)
  if (loop.test !== true) addAll(loop.broken, choice.false)
  loop.endOfTest = makeNext(choice.true, 0, -1)
}

export const pushFork = (state: State): Fork => {
  state.fork = emptyFork(state.fork)
  return state.fork
}

export const popFork = (state: State): void => {
  const last = state.fork
  state.fork = upperFork(state)
  replaceHead(state.fork, makeNext(last, 0, -1))
}

export const forkPath = (state: State): void => add(state.fork, makeNext(upperFork(state), -1, -1))

export const forkBypassPath = (state: State): void => add(state.fork, headOf(upperFork(state)))

export const pushChoice = (state: State, choice: Pick<Choice, 'kind' | 'isForkingAsResult'>): void => {
  const { fork } = state
  const { kind, isForkingAsResult } = choice
  state.choice = { upper: state.choice, kind, isForkingAsResult, true: emptyFork(fork), false: emptyFork(fork), nullish: emptyFork(fork), processed: false }
}

export const popChoice = (state: State): void => {
  const popped = choiceIn(state)
  const { fork } = state
  const head = headOf(fork)
  state.choice = popped.upper
  switch (popped.kind) {
    case '&&':
    case '||':
    case '??': {
      settleChoice(popped, head)
      if (popped.isForkingAsResult) {
        const parent = choiceIn(state)
        takeAll(parent.true, popped.true)
        takeAll(parent.false, popped.false)
        takeAll(parent.nullish, popped.nullish)
        parent.processed = true
        return
      }

      break
    }
    case 'test': {
      const side = popped.processed ? popped.false : popped.true
      clear(side)
      add(side, head)
      break
    }
    case 'loop':
      return
  }

  takeAll(popped.true, popped.false)
  replaceHead(fork, makeNext(popped.true, 0, -1))
}

type Side = 'true' | 'false' | 'nullish'

type LogicalSides = { right: Side; leaves: readonly Side[] }

const andSides: LogicalSides = { right: 'true', leaves: ['false', 'nullish'] }

// Each logical operator's side its right operand continues from, and the sides it leaves by before reaching it: `&&` leaves when false or nullish, `||` when true, `??` either way.
const logicalSides: ReadonlyMap<ChoiceKind, LogicalSides> = new Map<ChoiceKind, LogicalSides>([
  ['&&', andSides],
  ['||', { right: 'false', leaves: ['true'] }],
  ['??', { right: 'nullish', leaves: ['true', 'false'] }],
])

export const makeLogicalRight = (state: State): void => {
  const choice = choiceIn(state)
  const sides = heldOr(state.faults, logicalSides.get(choice.kind), andSides, 'logical operator open')
  const { fork } = state
  if (choice.processed) {
    const previous = choice[sides.right]
    replaceHead(fork, makeNext(previous, 0, -1))
    clear(previous)
    choice.processed = false
    return
  }

  const head = headOf(fork)
  for (const side of sides.leaves) add(choice[side], head)
  replaceHead(fork, makeNext(fork, -1, -1))
}

export const makeIfConsequent = (state: State): void => {
  const choice = choiceIn(state)
  settleChoice(choice, headOf(state.fork))
  choice.processed = false
  replaceHead(state.fork, makeNext(choice.true, 0, -1))
}

export const makeIfAlternate = (state: State): void => {
  const choice = choiceIn(state)
  clear(choice.true)
  add(choice.true, headOf(state.fork))
  choice.processed = true
  replaceHead(state.fork, makeNext(choice.false, 0, -1))
}

export const pushChain = (state: State): void => {
  state.chain = { upper: state.chain, choices: 0 }
}

export const popChain = (state: State): void => {
  const chain = chainIn(state)
  state.chain = chain.upper
  for (let index = chain.choices; index > 0; --index) popChoice(state)
}

export const makeOptionalNode = (state: State): void => {
  chainIn(state).choices += 1
  pushChoice(state, { kind: '??', isForkingAsResult: false })
}

export const pushBreak = (state: State, context: Pick<Break, 'breakable' | 'label'>): Break => {
  const { breakable, label } = context
  state.break = { upper: state.break, breakable, label, broken: emptyFork(state.fork) }
  return state.break
}

export const popBreak = (state: State): Break => {
  const context = breakIn(state)
  state.break = context.upper
  if (!context.breakable && !isEmpty(context.broken)) {
    add(context.broken, headOf(state.fork))
    replaceHead(state.fork, makeNext(context.broken, 0, -1))
  }

  return context
}

export const pushSwitch = (state: State, hasCase: boolean, label: string | null): void => {
  state.switch = { upper: state.switch, hasCase, defaultSegments: [], defaultBody: null, foundEmptyDefault: false, lastIsDefault: false, forks: 0 }
  pushBreak(state, { breakable: true, label })
}

export const popSwitch = (state: State): void => {
  const context = switchIn(state)
  state.switch = context.upper
  const { fork } = state
  const { broken } = popBreak(state)
  if (context.forks === 0) {
    if (!isEmpty(broken)) {
      add(broken, makeNext(fork, -1, -1))
      replaceHead(fork, makeNext(broken, 0, -1))
    }

    return
  }

  const lastSegments = headOf(fork)
  forkBypassPath(state)
  const lastCaseSegments = headOf(fork)
  add(broken, lastSegments)
  // A default that is not last runs after the last case falls through, so its body loops back from there.
  if (!context.lastIsDefault) {
    if (context.defaultBody) {
      disconnect(state, context.defaultSegments, context.defaultBody)
      makeLooped(state, lastCaseSegments, context.defaultBody)
    } else {
      add(broken, lastCaseSegments)
    }
  }

  for (let index = 0; index < context.forks; ++index) state.fork = upperFork(state)
  replaceHead(state.fork, makeNext(broken, 0, -1))
}

export const makeSwitchCaseBody = (state: State, body: { isEmpty: boolean; isDefault: boolean }): void => {
  const { isEmpty: isBodyEmpty, isDefault } = body
  const context = switchIn(state)
  if (!context.hasCase) return
  const parent = state.fork
  const fork = pushFork(state)
  add(fork, makeNext(parent, 0, -1))
  if (isDefault) {
    context.defaultSegments = headOf(parent)
    if (isBodyEmpty) context.foundEmptyDefault = true
    else context.defaultBody = headOf(fork)
  } else if (!isBodyEmpty && context.foundEmptyDefault) {
    context.foundEmptyDefault = false
    context.defaultBody = headOf(fork)
  }

  context.lastIsDefault = isDefault
  context.forks += 1
}

export const pushTry = (state: State, hasFinalizer: boolean): void => {
  const { fork } = state
  state.try = {
    upper: state.try,
    hasFinalizer,
    position: 'try',
    returned: emptyFork(fork),
    thrown: emptyFork(fork),
    lastOfTryIsReachable: false,
    lastOfCatchIsReachable: false,
  }
}

export const popTry = (state: State): void => {
  const context = tryIn(state)
  state.try = context.upper
  if (context.position === 'catch') {
    popFork(state)
    return
  }

  if (isEmpty(context.returned) && isEmpty(context.thrown)) return
  // The finally's fork runs a normal half and a leaving half, which goes on to return or throw.
  const head = headOf(state.fork)
  state.fork = upperFork(state)
  const half = head.length / 2
  const normal = head.slice(0, half)
  const leaving = head.slice(half)
  if (!isEmpty(context.returned)) addReturned(state, leaving)
  if (!isEmpty(context.thrown)) addThrown(state, leaving)
  replaceHead(state.fork, normal)
  // ESLint makes segments here and drops them, which only spends their ids, kept so ids match its own.
  if (!context.lastOfTryIsReachable && !context.lastOfCatchIsReachable) makeUnreachable(state.fork, 1, 0)
}

export const makeCatchBlock = (state: State): void => {
  const context = tryIn(state)
  const { fork } = state
  const thrown = context.thrown
  context.position = 'catch'
  context.thrown = emptyFork(fork)
  context.lastOfTryIsReachable = isReachable(fork)
  add(thrown, headOf(fork))
  const thrownSegments = makeNext(thrown, 0, -1)
  pushFork(state)
  forkBypassPath(state)
  add(state.fork, thrownSegments)
}

export const makeFinallyBlock = (state: State): void => {
  const context = tryIn(state)
  const { returned, thrown } = context
  const headOfLeaving = headOf(state.fork)
  if (context.position === 'catch') {
    popFork(state)
    context.lastOfCatchIsReachable = isReachable(state.fork)
  } else {
    context.lastOfTryIsReachable = isReachable(state.fork)
  }

  context.position = 'finally'
  if (isEmpty(returned) && isEmpty(thrown)) return
  const { fork } = state
  const segments = makeNext(fork, -1, -1)
  for (let index = 0; index < fork.count; ++index) {
    const previous = [segmentAt(state.faults, headOfLeaving, index)]
    for (const step of returned.list) previous.push(...step.slice(index, index + 1))
    for (const step of thrown.list) previous.push(...step.slice(index, index + 1))
    segments.push(newNext(nextId(state.ids), previous))
  }

  state.fork = leavingFork(state.fork)
  add(state.fork, segments)
}

export const makeYield = (state: State): void => {
  const { fork } = state
  if (!isReachable(fork)) return
  const leaving = headOf(fork)
  addReturned(state, leaving)
  addThrown(state, leaving)
  replaceHead(fork, makeNext(fork, -1, -1))
}

// The first node that can throw inside a try forks the path to its catch, once per block.
export const makeFirstThrowable = (state: State): void => {
  const { fork } = state
  if (!isReachable(fork)) return
  const context = throwContextOf(state)
  if (!context || !isEmpty(context.thrown)) return
  add(context.thrown, headOf(fork))
  replaceHead(fork, makeNext(fork, -1, -1))
}

export const pushLoop = (state: State, type: LoopType, label: string | null): void => {
  const { broken } = pushBreak(state, { breakable: true, label })
  if (type === 'WhileStatement' || type === 'DoWhileStatement' || type === 'ForStatement') pushChoice(state, { kind: 'loop', isForkingAsResult: false })
  state.loop = {
    upper: state.loop,
    type,
    label,
    broken,
    test: undefined,
    continueDestination: null,
    continued: emptyFork(state.fork),
    entry: null,
    endOfInit: null,
    testSegments: null,
    endOfTest: null,
    update: null,
    endOfUpdate: null,
    previous: null,
    left: null,
    endOfLeft: null,
  }
}

export const popLoop = (state: State): void => {
  const context = loopIn(state)
  state.loop = context.upper
  const { fork } = state
  const { broken } = popBreak(state)
  switch (context.type) {
    case 'WhileStatement':
    case 'ForStatement':
      popChoice(state)
      makeLooped(state, headOf(fork), segmentsIn(state, context.continueDestination))
      break
    case 'DoWhileStatement': {
      const choice = choiceIn(state)
      popChoice(state)
      if (!choice.processed) {
        add(choice.true, headOf(fork))
        add(choice.false, headOf(fork))
      }

      if (context.test !== true) addAll(broken, choice.false)
      const entry = segmentsIn(state, context.entry)
      for (const segments of choice.true.list) makeLooped(state, segments, entry)
      break
    }
    case 'ForInStatement':
    case 'ForOfStatement':
      add(broken, headOf(fork))
      makeLooped(state, headOf(fork), segmentsIn(state, context.left))
      break
  }

  if (isEmpty(broken)) replaceHead(fork, makeUnreachable(fork, -1, -1))
  else replaceHead(fork, makeNext(broken, 0, -1))
}

export const makeWhileTest = (state: State, test: boolean | undefined): void => {
  const context = loopIn(state)
  const segments = makeNext(state.fork, 0, -1)
  context.test = test
  context.continueDestination = segments
  replaceHead(state.fork, segments)
}

export const makeWhileBody = (state: State): void => {
  const context = loopIn(state)
  const choice = choiceIn(state)
  const { fork } = state
  if (!choice.processed) {
    add(choice.true, headOf(fork))
    add(choice.false, headOf(fork))
  }

  if (context.test !== true) addAll(context.broken, choice.false)
  replaceHead(fork, makeNext(choice.true, 0, -1))
}

export const makeDoWhileBody = (state: State): void => {
  const context = loopIn(state)
  const segments = makeNext(state.fork, -1, -1)
  context.entry = segments
  replaceHead(state.fork, segments)
}

export const makeDoWhileTest = (state: State, test: boolean | undefined): void => {
  const context = loopIn(state)
  context.test = test
  if (isEmpty(context.continued)) return
  add(context.continued, headOf(state.fork))
  replaceHead(state.fork, makeNext(context.continued, 0, -1))
}

export const makeForTest = (state: State, test: boolean | undefined): void => {
  const context = loopIn(state)
  const { fork } = state
  const endOfInit = headOf(fork)
  const segments = makeNext(fork, -1, -1)
  context.test = test
  context.endOfInit = endOfInit
  context.continueDestination = segments
  context.testSegments = segments
  replaceHead(fork, segments)
}

export const makeForUpdate = (state: State): void => {
  const context = loopIn(state)
  const { fork } = state
  if (context.testSegments) finalizeForTest(context, choiceIn(state), headOf(fork))
  else context.endOfInit = headOf(fork)
  const segments = makeDisconnected(fork, -1, -1)
  context.continueDestination = segments
  context.update = segments
  replaceHead(fork, segments)
}

export const makeForBody = (state: State): void => {
  const context = loopIn(state)
  const { fork } = state
  if (context.update) {
    context.endOfUpdate = headOf(fork)
    if (context.testSegments) makeLooped(state, context.endOfUpdate, context.testSegments)
  } else if (context.testSegments) {
    finalizeForTest(context, choiceIn(state), headOf(fork))
  } else {
    context.endOfInit = headOf(fork)
  }

  let body = context.endOfTest
  if (!body) {
    const previous = emptyFork(fork)
    add(previous, segmentsIn(state, context.endOfInit))
    if (context.endOfUpdate) add(previous, context.endOfUpdate)
    body = makeNext(previous, 0, -1)
  }

  context.continueDestination = context.continueDestination ?? body
  replaceHead(fork, body)
}

export const makeForInOfLeft = (state: State): void => {
  const context = loopIn(state)
  const { fork } = state
  const segments = makeDisconnected(fork, -1, -1)
  context.previous = headOf(fork)
  context.left = segments
  context.continueDestination = segments
  replaceHead(fork, segments)
}

export const makeForInOfRight = (state: State): void => {
  const context = loopIn(state)
  const { fork } = state
  const segments = segmentsIn(state, context.previous).map((previous) => newNext(nextId(state.ids), [previous]))
  context.endOfLeft = headOf(fork)
  replaceHead(fork, segments)
}

export const makeForInOfBody = (state: State): void => {
  const context = loopIn(state)
  const { fork } = state
  const segments = segmentsIn(state, context.endOfLeft).map((previous) => newNext(nextId(state.ids), [previous]))
  makeLooped(state, headOf(fork), segmentsIn(state, context.left))
  add(context.broken, headOf(fork))
  replaceHead(fork, segments)
}

export const makeBreak = (state: State, label: string | null): void => {
  const { fork } = state
  if (!isReachable(fork)) return
  const context = breakContextOf(state, label)
  if (context) add(context.broken, headOf(fork))
  replaceHead(fork, makeUnreachable(fork, -1, -1))
}

export const makeContinue = (state: State, label: string | null): void => {
  const { fork } = state
  if (!isReachable(fork)) return
  const context = continueContextOf(state, label)
  if (context) {
    if (context.continueDestination) {
      makeLooped(state, headOf(fork), context.continueDestination)
      if (context.type === 'ForInStatement' || context.type === 'ForOfStatement') add(context.broken, headOf(fork))
    } else {
      add(context.continued, headOf(fork))
    }
  }

  replaceHead(fork, makeUnreachable(fork, -1, -1))
}

export const makeReturn = (state: State): void => {
  const { fork } = state
  if (!isReachable(fork)) return
  addReturned(state, headOf(fork))
  replaceHead(fork, makeUnreachable(fork, -1, -1))
}

export const makeThrow = (state: State): void => {
  const { fork } = state
  if (!isReachable(fork)) return
  addThrown(state, headOf(fork))
  replaceHead(fork, makeUnreachable(fork, -1, -1))
}

export const makeFinal = (state: State): void => {
  if (someReachable(state.current)) addEnding(state, 'returned', state.current)
}
