import { describe, expect, it } from 'vite-plus/test'
import { noFaults } from '../../../utils/faults.ts'
import { add, clear, emptyFork, type Fork, flattenUnused, headOf, idsFrom, isEmpty, leavingFork, makeDisconnected, makeNext, makeUnreachable, markUsed, nextId, rootFork, rootSegment, segmentAt } from './segments.ts'

const freshFork = (): Fork => {
  const ids = idsFrom('s')
  return rootFork(ids, noFaults(), rootSegment(ids))
}

describe(
  'All Segment Tests',
  {
    meta: {
      justifies: [
        {
          id: 'no-split|src/graph/cfg/code-paths/segments.ts|markUsed|0|segment.allPrevious',
          basis: '15209672d8e3388d3dd250ab4191fd51375ca242aeed0b4823b9af96f821cee0',
          reason: 'it returns nothing and works by linking the segments it is given',
        },
      ],
    },
  },
  () => {
    it('keeps the error of a head asked of an empty fork and of a run a step has no segment for', { meta: { steps: 4 } }, () => {
      const [first, second] = [freshFork(), freshFork()]
      clear(first)
      headOf(first)
      segmentAt(second.faults, [], 0)
      expect([first.faults.error?.message, second.faults.error?.message]).toEqual(['no head of a fork', 'no segment of a run'])
    })

    it('numbers ids from one after their prefix', { meta: { steps: 0 } }, () => {
      const ids = idsFrom('s')
      expect([nextId(ids), nextId(ids)]).toEqual(['s1', 's2'])
    })

    it('links a segment to those before it once it is used, and only once', { meta: { steps: 29 } }, () => {
      const fork = freshFork()
      const [first] = headOf(fork)
      const [next] = makeNext(fork, -1, -1)
      if (!first || !next) return expect.unreachable('a root fork is one segment wide')

      markUsed(first)
      const [linked] = makeNext(fork, -1, -1)
      if (!linked) return expect.unreachable('a root fork is one segment wide')

      markUsed(linked)
      markUsed(linked)
      expect([first.allNext, next.used]).toEqual([[linked], false])
    })

    it('reads an unused segment as those before it, each kept once', { meta: { steps: 20 } }, () => {
      const fork = freshFork()
      const [first] = headOf(fork)
      if (!first) return expect.unreachable('a root fork is one segment wide')

      markUsed(first)
      const unused = makeNext(fork, -1, -1)
      expect(flattenUnused([...unused, ...unused, first])).toEqual([first])
    })

    it('makes a following segment reachable, an unreachable one not and a disconnected one following nothing', { meta: { steps: 35 } }, () => {
      const fork = freshFork()
      const [first] = headOf(fork)
      if (!first) return expect.unreachable('a root fork is one segment wide')

      markUsed(first)
      const made = [makeNext, makeUnreachable, makeDisconnected].flatMap((make) => make(fork, -1, -1))
      expect(made.map(({ reachable, allPrevious }) => [reachable, allPrevious.length])).toEqual([
        [true, 1],
        [false, 1],
        [true, 0],
      ])
    })

    it('merges a run too wide for its fork until it fits', { meta: { steps: 18 } }, () => {
      const root = freshFork()
      const leaving = leavingFork(root)
      add(leaving, [...headOf(root), ...headOf(root)])
      const narrow = emptyFork(root)
      expect(isEmpty(narrow)).toBe(true)
      add(narrow, headOf(leaving))
      expect([headOf(leaving).length, headOf(narrow).length]).toEqual([2, 1])
    })
  },
)
