import type { Node, Visit } from '../utils/ast.ts'
import { type Decide, type Probe, probeOf, readsPlainly } from './decide.ts'

// Each case of a switch, and its default, which runs when no case matches.
export const switches = ({ node }: Visit, { add, source }: Decide): void => {
  if (node.type !== 'SwitchStatement') return
  // Only a switch on a plain read is observed, since the instrumenter reads its discriminant once for every case.
  const discriminant = readsPlainly(node.discriminant) ? source.slice(node.discriminant.start, node.discriminant.end) : null
  // An empty case falls through, so its true side starts at the first statement of a case after it.
  const caseProbe = discriminant === null ? null : (test: Node): Probe => probeOf('case', test, discriminant)
  for (const [index, item] of node.cases.entries()) {
    const [first] = node.cases.slice(index).flatMap((each) => each.consequent)
    if (item.test) add('case', item.start, item, item.test, first && { node: first, side: true }, caseProbe?.(item.test))
  }

  const fallback = node.cases.find((item) => !item.test) ?? node
  // A default written last runs once every case before it missed, so its keyword is observed as one more case.
  const last = node.cases.at(-1)
  const isLastDefault = discriminant !== null && last !== undefined && !last.test
  add('switchDefault', fallback.start, fallback, node.discriminant, undefined, isLastDefault ? probeOf('default', { start: last.start, end: last.start + 'default'.length }, discriminant) : undefined)
}
