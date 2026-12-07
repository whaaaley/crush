import { describe, expect, it } from 'vite-plus/test'
import { parsedOf } from '../../../utils/ast.testing.ts'
import { noFaults } from '../../../utils/faults.ts'
import { type Graph, pathsOf } from '../paths.ts'
import { idsFrom } from './segments.ts'
import * as path from './state.ts'
import { dataOf } from '../../../utils/safe.testing.ts'

let parses = 0

// The code path of the one function a source declares.
const graphOf = (source: string): Graph => {
  const graph = dataOf(pathsOf(parsedOf(source, `fresh-${parses++}.js`))).graphs.find(({ root }) => root.type === 'FunctionDeclaration')
  return graph ?? expect.unreachable('the source declares a function')
}

const segmentsHolding = (graph: Graph, type: string): Graph['segments'] => graph.segments.filter(({ nodes }) => nodes.some((node) => node.type === type))

describe(
  'All State Tests',
  {
    meta: {
      justifies: [
        {
          id: 'tell|src/graph/cfg/code-paths/state.ts|stateOf|0|[]',
          basis: 'dba437f8228051d49f4f51b973eb44391ce455c66a11071d49ab7a08fac0d1b8',
          reason: 'the first node forwards the current segments to the head before anything else reads them, and ending a segment that was never open does nothing',
        },
        {
          id: 'tell|src/graph/cfg/code-paths/state.ts|popFork|0|-1',
          basis: 'c8a4a15aa3beda37fc0ca91d59948d36b419cf9ef81f26ae457cbf0d4b9f700a',
          reason: 'only a catch and a pattern default are popped, and each pushed exactly two runs, so the last step is step one',
        },
        {
          id: 'tell|src/graph/cfg/code-paths/state.ts|popChoice|1|popChoice',
          basis: '57d44f58b614db8e62c5b6c5a4f525e4d464657dfaead2061385c2f85d4939ed',
          reason: 'every choice kind has a case, so an added default never runs',
        },
        {
          id: 'tell|src/graph/cfg/code-paths/state.ts|popLoop|1|popLoop',
          basis: '2eb016a7d4d88d81eba12fa5cc065a7c4ba00ca47c84dcf34f8a0544e5926095',
          reason: 'every loop type has a case, so an added default never runs',
        },
        {
          id: 'tell|src/graph/cfg/code-paths/state.ts|pushSwitch|0|[]',
          basis: '20a97b5d0d15f663861e90b1b7180dfaba84bc4e14a09421cea8216fcb6e7a8e',
          reason: 'a default body is only ever set beside the default segments it is read with, so the starting list is never read',
        },
        {
          id: 'tell|src/graph/cfg/code-paths/state.ts|pushSwitch|1|false',
          basis: '97735fffaff684ea27ab54d8ceef71821bc5cf85c09726e5992413377137f5fd',
          reason: 'the last case is only asked about once a case body was made, which sets it',
        },
        {
          id: 'tell|src/graph/cfg/code-paths/state.ts|pushTry|0|false',
          basis: '2eaccff210a332b0718fcd62ee0a8965ee30eba1d0026fb7027e07085f6205b4',
          reason: 'entering the catch or the finally sets it before the one place that reads it',
        },
        {
          id: 'tell|src/graph/cfg/code-paths/state.ts|pushLoop|0|false',
          basis: '251abb297e32b3a0e1902a1a1bae4ac3d07573b4fba8254ea5e3224f0db677b9',
          reason: 'only the logical kinds read whether a choice forks as its result, and this one is a loop',
        },
        {
          id: 'crush|src/graph/cfg/code-paths/state.ts|makeWhileBody|0|!choice.processed',
          basis: '49b732464bcba875e4933ed0e31d0de3ab948a646ace3f1505698bcebef6f7dc',
          reason: 'a processed choice already lists the head on both sides, and a run listed twice is merged once',
        },
      ],
    },
  },
  () => {
    it('keeps a segment that both returns and throws once among the final ones', { meta: { steps: 1085 } }, () => {
      const { final, returned, thrown } = graphOf('function* f() { yield a }')
      expect(new Set(final).size).toBe(final.length)
      expect(thrown).toHaveLength(1)
      expect(returned).toEqual(expect.arrayContaining(thrown))
    })

    it('ends the path at a return inside a try with a catch and no finally', { meta: { steps: 1528 } }, () => {
      const graph = graphOf('function f() { try { return 1 } catch {} }')
      const [returning] = segmentsHolding(graph, 'ReturnStatement')
      expect(graph.returned).toContain(returning?.id)
    })

    it('runs every return of a try through its finally', { meta: { steps: 2624 } }, () => {
      const graph = graphOf('function f() { try { if (a) return 1; return 2 } finally { c() } }')
      const reachable = new Set(graph.segments.filter((segment) => segment.reachable).map(({ id }) => id))
      const [first, second] = segmentsHolding(graph, 'ReturnStatement').map(({ next }) => next.filter((id) => reachable.has(id)))
      expect(first).toHaveLength(1)
      expect(second).toEqual(first)
    })

    it('spends the ids ESLint spends after a finally whose catch alone falls through', { meta: { steps: 3816 } }, () => {
      const { segments } = graphOf('function f() { try { return a } catch (e) { b() } finally { c() } if (d) e() }')
      expect(segments.map(({ id }) => id)).toEqual(['s2_1', 's2_2', 's2_3', 's2_4', 's2_5', 's2_7', 's2_8', 's2_9', 's2_10'])
    })
  },
)

describe('broken walks', () => {
  it('keep the first error of a part left or walked without being entered', { meta: { steps: 118 } }, () => {
    const broken: ((state: path.State) => void)[] = [
      path.popChoice,
      path.popChain,
      path.popBreak,
      path.popLoop,
      path.popSwitch,
      path.popTry,
      path.popFork,
      (state): void => {
        path.pushChoice(state, { kind: 'test', isForkingAsResult: false })
        path.makeLogicalRight(state)
      },
      (state): void => {
        path.pushLoop(state, 'ForOfStatement', null)
        path.makeForInOfRight(state)
      },
    ]
    const messages = broken.map((walk) => {
      const faults = noFaults()
      walk(path.stateOf(idsFrom('s'), faults, () => {}))
      return faults.error?.message
    })
    expect(messages).toEqual(['no choice open', 'no chain open', 'no break context open', 'no loop open', 'no switch open', 'no try open', 'no fork around the current one', 'no logical operator open', 'no segments of a loop part'])
  })
})
