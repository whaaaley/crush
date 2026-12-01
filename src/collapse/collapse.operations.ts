import type { Dedent, Edit } from '../crushes/crush.ts'
import { indentEndPattern } from '../crushes/fold.ts'
import { lineStartsOf, parse } from '../utils/ast.ts'
import { itemAt } from '../utils/lookup.ts'
import type { CollapseInput, CollapseOutput, Fallen } from './collapse.schema.ts'

type Span = { start: number; end: number }

// Two spans meet when one changes text the other changes or lands inside, where spans side by side do not.
const overlaps = (left: Span, right: Span): boolean => {
  return Math.max(left.start, right.start) < Math.min(left.end, right.end) || (left.start === left.end ? right.start < left.start && left.start < right.end : right.start === right.end && left.start < right.start && right.start < left.end)
}

// Two edits meet when their spans do, or when both add text at one place and the texts differ, where nothing says which goes first.
const meets = (left: Edit, right: Edit): boolean => overlaps(left, right) || (left.start === left.end && right.start === right.end && left.start === right.start && left.text !== right.text)

// An edit sits within another that takes text out around it; one that only adds text holds nothing.
const within = (inner: Span, outer: Span): boolean => outer.start < outer.end && outer.start <= inner.start && inner.end <= outer.end

const hullOf = ({ edits }: Fallen): Span => ({ start: Math.min(...edits.map(({ start }) => start)), end: Math.max(...edits.map(({ end }) => end)) })

// The columns the dedents take off a line starting at an offset.
const depthAt = (dedents: Dedent[], line: number): number => dedents.filter(({ start, end }) => start < line && line < end).reduce((sum, dedent) => sum + dedent.by, 0)

const indentOf = (text: string): number => text.search(indentEndPattern)

// The indentation the dedents take off each line starting inside them, as an edit per line, less wherever the line is shallower.
const dedentEdits = (source: string, dedents: Dedent[]): Edit[] => {
  const edits: Edit[] = []
  for (const line of lineStartsOf(source).slice(1)) {
    const depth = indentOf(source.slice(line, line + depthAt(dedents, line)))
    if (depth) edits.push({ start: line, end: line + depth, text: '' })
  }

  return edits
}

// A source with the edits and dedents of the crushes kept applied at its original offsets.
const renderedOf = (source: string, kept: Fallen[]): string => {
  const keptEdits = kept.flatMap(({ edits }) => edits)
  // A line a kept edit already changes the start of keeps the indentation that edit left it.
  const dedents = kept.flatMap((each) => each.dedents)
  const lines = dedentEdits(source, dedents).filter((edit) => !keptEdits.some((other) => overlaps(edit, other)))
  const parts: string[] = []
  let cursor = 0
  for (const edit of [...keptEdits, ...lines].toSorted((left, right) => left.start - right.start || left.end - right.end)) {
    // A line an edit adds sits as deep as the lines around it did, so it moves out with them.
    const isAddedLine = edit.start === edit.end && source.charAt(edit.start - 1) === '\n'
    const text = isAddedLine ? edit.text.slice(Math.min(depthAt(dedents, edit.start), indentOf(edit.text))) : edit.text
    parts.push(source.slice(cursor, edit.start), text)
    cursor = edit.end
  }

  parts.push(source.slice(cursor))
  return parts.join('')
}

// Sorts each fallen crush, in order, as applied, covered, clashed or broken, a crush `stands` refuses being broken.
const sortedOf = (fallen: Fallen[], order: number[], stands: (kept: Fallen[]) => boolean): Omit<CollapseOutput, 'source'> => {
  const keptEdits: Edit[] = []
  const sorted: Omit<CollapseOutput, 'source'> = { applied: [], covered: [], clashed: [], broken: [] }
  for (const index of order) {
    const crush = itemAt(fallen, index)
    const { edits } = crush
    if (edits.some((edit) => keptEdits.some((other) => meets(edit, other)))) {
      const isCovered = edits.every((edit) => keptEdits.some((other) => within(edit, other)))
      if (isCovered) sorted.covered.push(index)
      else sorted.clashed.push(index)
    } else if (stands([...sorted.applied.map((kept) => itemAt(fallen, kept)), crush])) {
      keptEdits.push(...edits)
      sorted.applied.push(index)
    } else sorted.broken.push(index)
  }

  return sorted
}

// Applies each fallen crush whole or not at all, the one reaching over the most text first and the first of two reaching alike.
// A crush whose every edit sits inside text a kept crush already changed goes with it, as a forced test inside a folded branch.
// A crush meeting a kept one any other way is refused, as the second of two operands of one link, since each fell alone and never together.
// Should the result not parse, the crushes are taken one at a time, and each whose text no longer parses with those kept before it is backed off.
export const collapsedOf = ({ path, source, fallen }: CollapseInput): CollapseOutput => {
  const hulls = fallen.map(hullOf)
  const sizes = hulls.map(({ start, end }) => end - start)
  const order = fallen.map((_, index) => index).toSorted((left, right) => itemAt(sizes, right) - itemAt(sizes, left) || itemAt(hulls, left).start - itemAt(hulls, right).start)
  const parses = (kept: Fallen[]): boolean => !parse(renderedOf(source, kept), path).error
  const whole = sortedOf(fallen, order, () => true)
  const sorted = parses(whole.applied.map((index) => itemAt(fallen, index))) ? whole : sortedOf(fallen, order, parses)
  return {
    source: renderedOf(
      source,
      sorted.applied.map((index) => itemAt(fallen, index)),
    ),
    ...sorted,
  }
}
