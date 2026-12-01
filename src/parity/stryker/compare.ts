import { sameCode } from './equivalence.ts'
import { type Edit, editOf, keyOf, type Mutant } from './normalize.ts'

export type Comparison = { matched: number; onlyStryker: Edit[]; onlyCrush: Edit[] }

// `fits` says whether a crush mutant's span may stand for a StrykerJS one's, so the same change written over the wrong span never pairs.
type CompareInput = { source: string; stryker: readonly Mutant[]; crush: readonly Mutant[]; fits: (stryker: Mutant, crush: Mutant) => boolean }

// The code of a span with a mutant written into it.
const appliedTo = (source: string, span: { start: number; end: number }, mutant: Mutant): string => `${source.slice(span.start, mutant.start)}${mutant.replacement}${source.slice(mutant.end, span.end)}`

// Whether two mutants of one mutator at overlapping spans write the same tree over the span holding both, which Babel's printing alone cannot tell apart.
const sameTree = (source: string, a: Mutant, b: Mutant): boolean => {
  if (a.mutator !== b.mutator || a.start > b.end || b.start > a.end) return false
  const span = { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end) }
  return sameCode(appliedTo(source, span, a), appliedTo(source, span, b))
}

// Pairs the two lists as multisets of edits, so a change both tools make twice must appear twice on each side.
// What text leaves unpaired is paired again by tree, so only a mutant no tree on the other side matches stays.
export const compare = ({ source, stryker, crush, fits }: CompareInput): Comparison => {
  const waiting = new Map<string, Edit[]>()
  for (const mutant of crush) {
    const edit = editOf(source, mutant)
    const key = keyOf(edit)
    const list = waiting.get(key)
    if (list) list.push(edit)
    else waiting.set(key, [edit])
  }

  let matched = 0
  const textless: Edit[] = []
  for (const mutant of stryker) {
    const edit = editOf(source, mutant)
    const list = waiting.get(keyOf(edit)) ?? []
    const at = list.findIndex((other) => fits(mutant, other.mutant))
    if (at === -1) textless.push(edit)
    else {
      list.splice(at, 1)
      matched++
    }
  }

  const leftover = [...waiting.values()].flat()
  const taken = new Set<Edit>()
  const onlyStryker: Edit[] = []
  for (const edit of textless) {
    const partner = leftover.find((other) => !taken.has(other) && fits(edit.mutant, other.mutant) && sameTree(source, edit.mutant, other.mutant))
    if (partner) {
      taken.add(partner)
      matched++
    } else onlyStryker.push(edit)
  }

  const byPlace = (a: Edit, b: Edit): number => a.at - b.at
  return { matched, onlyStryker: onlyStryker.sort(byPlace), onlyCrush: leftover.filter((edit) => !taken.has(edit)).sort(byPlace) }
}
