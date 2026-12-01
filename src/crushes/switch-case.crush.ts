import { ofType, tokenAt } from '../utils/ast.ts'
import { type Crush, forksFor, replaced, type Site } from './crush.ts'
import { declaresForOthers, isFirstClause, isOnlyLabeled, removedClause } from './fold.ts'

// Drops one case's label, or its written default's: a clause only its label reaches goes whole, and one an earlier clause falls into keeps its statements, so that fall still runs them.
// A clause declaring a name written outside it keeps its statements too, and as the first clause, with none before it to take them, it is left standing.
export const switchCase: Crush = {
  name: 'switch-case',
  decisionKinds: ['case', 'switchDefault'],
  sitesIn: ({ source, forks, shape }) => {
    return forksFor(switchCase, forks).flatMap((decision): Site[] => {
      const node = ofType(decision.node, 'SwitchCase')
      const end = tokenAt({ source, comments: shape.comments, token: ':', from: node.test ? node.test.end : node.start, to: node.end }) + 1
      const site = replaced(decision, decision.kind === 'case' ? 'case' : 'default', false, { start: node.start, end }, '')
      if (isOnlyLabeled(shape, node) && !declaresForOthers(shape, node)) return [{ ...site, ...removedClause(shape, node) }]
      return isFirstClause(shape, node) ? [] : [site]
    })
  },
}
