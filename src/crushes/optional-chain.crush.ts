import { readsPlainly } from '../decisions/decide.ts'
import { type Node, present, tokenAt, walk } from '../utils/ast.ts'
import { type Crush, forksFor, replaced, type Site } from './crush.ts'
import { opensListed } from './fold.ts'

// Forces one optional link present, its `?.` read as a plain link, or absent, the whole chain it short-circuits read as undefined.
// An absent link's object still runs, as judging runs it, so one that does more than read stays behind a `void`.
const sitesIn: Crush['sitesIn'] = ({ source, parsed, forks, shape }) => {
  const chains: Node[] = []
  walk(parsed.program, ({ node }) => {
    if (node.type === 'ChainExpression') chains.push(node)
  })
  return forksFor({ decisionKinds: ['optional'] }, forks).flatMap((decision): Site[] => {
    const { node } = decision
    if (node.type !== 'MemberExpression' && node.type !== 'CallExpression') return []
    const object = node.type === 'MemberExpression' ? node.object : node.callee
    const at = tokenAt({ source, comments: shape.comments, token: '?.', from: object.end, to: node.end })
    const after = source[at + 2]
    const plain = after === '(' || after === '[' ? '' : '.'
    // The innermost chain holding the link is what an absent object short-circuits to undefined.
    // The walk lists chains by where they start, and none starts between the link's own chain and the link, so the last one starting at or before it holds it.
    const chain = present(chains.findLast((each) => each.start <= node.start))
    const voided = `void ${source.slice(object.start, object.end)}`
    // A `void` opening a statement stands bare, and anywhere else takes parentheses, which keep it whole beside any operator.
    const absent = readsPlainly(object) ? 'undefined' : opensListed(shape, chain) ? voided : `(${voided})`
    return [replaced(decision, 'absent', false, { start: at, end: at + 2 }, plain), replaced(decision, 'present', true, chain, absent)]
  })
}

export const optionalChain: Crush = { name: 'optional-chain', decisionKinds: ['optional'], sitesIn }
