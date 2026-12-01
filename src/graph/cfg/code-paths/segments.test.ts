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
        {
          id: 'same-result|src/graph/cfg/code-paths/segments.ts|markUsed|0|segment.allPrevious',
          basis: 'e783ccbb9e8c991cbd124762fa307b6a33c3e2eed54aa20153202eb81517e88c',
          reason: 'it returns nothing and works by linking the segments it is given',
        },
        {
          id: 'same-result|src/graph/cfg/code-paths/segments.ts|flattenUnused|0|segments',
          basis: '79003938219095bc8810f77df7f784aaca7289f6b69d78742e988babc59f5938',
          reason: 'a segment given twice, or through an unused one, is kept once, so lists of different lengths flatten alike',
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
