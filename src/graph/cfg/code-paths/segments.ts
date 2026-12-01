import { type Faults, heldOr, noFaults } from '../../../utils/faults.ts'

// A block of code that always runs together, linked both ways to the blocks around it, as ESLint's CodePathSegment.
// A segment is detached until used, knowing the segments before it while they do not yet list it.
// ESLint's reachable-only links and looped predecessors are left out, since no reader of the graph uses them.
export type PathSegment = {
  id: string
  allNext: PathSegment[]
  allPrevious: PathSegment[]
  reachable: boolean
  used: boolean
  loops: string[]
}

// The ids one code path has given out, each its prefix and a count.
export type Ids = { prefix: string; count: number }

// Parallel runs of segments, `count` wide: one inside no `finally`, doubled by each `finally` the path sits in, as ESLint's ForkContext.
export type Fork = { ids: Ids; faults: Faults; upper: Fork | null; count: number; list: PathSegment[][] }

export const idsFrom = (prefix: string): Ids => ({ prefix, count: 0 })

export const nextId = (ids: Ids): string => {
  ids.count += 1
  return `${ids.prefix}${ids.count}`
}

const segmentOf = (id: string, allPrevious: PathSegment[], reachable: boolean): PathSegment => ({
  id,
  allNext: [],
  allPrevious,
  reachable,
  used: false,
  loops: [],
})

const noSegment: PathSegment = { id: '', allNext: [], allPrevious: [], reachable: false, used: false, loops: [] }

export const noSegments: PathSegment[] = []

export const noFork: Fork = { ids: idsFrom(''), faults: noFaults(), upper: null, count: 1, list: [] }

// The segment of one parallel run, which every step of a fork has one of.
export const segmentAt = (faults: Faults, segments: PathSegment[], index: number): PathSegment => heldOr(faults, segments[index], noSegment, 'segment of a run')

// An unused segment stands for the segments before it, so a segment never links to one nothing entered.
export const flattenUnused = (segments: PathSegment[]): PathSegment[] => {
  const done = new Set<PathSegment>()
  for (const segment of segments) {
    if (segment.used) done.add(segment)
    else for (const previous of segment.allPrevious) done.add(previous)
  }

  return [...done]
}

export const markUsed = (segment: PathSegment): void => {
  if (segment.used) return
  segment.used = true
  for (const previous of segment.allPrevious) {
    previous.allNext.push(segment)
  }
}

export const someReachable = (segments: PathSegment[]): boolean => segments.some((segment) => segment.reachable)

export const newNext = (id: string, allPrevious: PathSegment[]): PathSegment => segmentOf(id, flattenUnused(allPrevious), someReachable(allPrevious))

// The unreachable segment after a `return` is used at once, since `if (a) return a; foo()` must keep it.
const newUnreachable = (id: string, allPrevious: PathSegment[]): PathSegment => {
  const segment = segmentOf(id, flattenUnused(allPrevious), false)
  markUsed(segment)
  return segment
}

const newDisconnected = (id: string, allPrevious: PathSegment[]): PathSegment => segmentOf(id, [], someReachable(allPrevious))

// One new segment per parallel run, after that run's segments from step `start` through `end`, a negative step counting from the last.
const createSegments = (fork: Fork, start: number, end: number, create: (id: string, allPrevious: PathSegment[]) => PathSegment): PathSegment[] => {
  const { list, faults } = fork
  const first = start >= 0 ? start : list.length + start
  const last = end >= 0 ? end : list.length + end
  const segments: PathSegment[] = []
  for (let index = 0; index < fork.count; ++index) {
    const allPrevious: PathSegment[] = []
    for (let step = first; step <= last; ++step) allPrevious.push(segmentAt(faults, heldOr(faults, list[step], noSegments, 'step of a fork'), index))
    segments.push(create(nextId(fork.ids), allPrevious))
  }

  return segments
}

// A `break` out of a `finally` leaves twice the runs the fork holds, so pairs half the list apart merge until it fits.
const mergeExtra = (fork: Fork, segments: PathSegment[]): PathSegment[] => {
  let current = segments
  while (current.length > fork.count) {
    const half = Math.floor(current.length / 2)
    const merged: PathSegment[] = []
    for (let index = 0; index < half; ++index) merged.push(newNext(nextId(fork.ids), [segmentAt(fork.faults, current, index), segmentAt(fork.faults, current, index + half)]))
    current = merged
  }

  return current
}

export const headOf = (fork: Fork): PathSegment[] => heldOr(fork.faults, fork.list.at(-1), noSegments, 'head of a fork')

export const isEmpty = (fork: Fork): boolean => fork.list.length === 0

export const isReachable = (fork: Fork): boolean => someReachable(headOf(fork))

export const makeNext = (fork: Fork, start: number, end: number): PathSegment[] => createSegments(fork, start, end, newNext)

export const makeUnreachable = (fork: Fork, start: number, end: number): PathSegment[] => createSegments(fork, start, end, newUnreachable)

export const makeDisconnected = (fork: Fork, start: number, end: number): PathSegment[] => createSegments(fork, start, end, newDisconnected)

export const add = (fork: Fork, segments: PathSegment[]): void => {
  fork.list.push(mergeExtra(fork, segments))
}

export const replaceHead = (fork: Fork, segments: PathSegment[]): void => {
  fork.list.splice(-1, 1, mergeExtra(fork, segments))
}

export const addAll = (fork: Fork, other: Fork): void => {
  fork.list.push(...other.list)
}

// Moves every segment list of the other fork onto this one, leaving the other empty, so a chain of nested choices hands its lists up without copying them at every level.
export const takeAll = (fork: Fork, other: Fork): void => {
  if (fork.list.length) fork.list.push(...other.list)
  else fork.list = other.list
  other.list = []
}

export const clear = (fork: Fork): void => {
  fork.list = []
}

export const rootSegment = (ids: Ids): PathSegment => segmentOf(nextId(ids), [], true)

export const rootFork = (ids: Ids, faults: Faults, root: PathSegment): Fork => ({ ids, faults, upper: null, count: 1, list: [[root]] })

export const emptyFork = (parent: Fork): Fork => ({ ids: parent.ids, faults: parent.faults, upper: parent, count: parent.count, list: [] })

// Inside a `finally`, the path leaving it forks from the normal one, so the new fork is twice as wide.
export const leavingFork = (parent: Fork): Fork => ({ ids: parent.ids, faults: parent.faults, upper: parent, count: 2 * parent.count, list: [] })
