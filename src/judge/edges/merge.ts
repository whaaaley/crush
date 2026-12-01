import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { collapsedOf } from '../../collapse/collapse.operations.ts'
import { readJustifications } from '../../justify/edges/load.ts'
import { justifiedOf } from '../../justify/justify.operations.ts'
import { siteQuestionsOf } from '../../questions/questions.operations.ts'
import { hashOf } from '../../record/record.operations.ts'
import { type CrushError, failed } from '../../utils/errors.ts'
import type { Safe } from '../../utils/safe.ts'
import { candidatesHashOf, candidatesOf, functionsOf, heldAfter, holdBasisOf, judgedSitesOf, mergedOf, verdictBasesOf } from '../judge.operations.ts'
import type { JudgeEdges } from './judge.edges.ts'
import { crushFolderOf, refusedMarkerOf } from './vitest.ts'

type Merge = { candidates: number; held: number; justified: number; saveHolds: () => void }

// The crushes collapse may apply together, which the joint check then forces in each test file.
export const mergeJudged = (edges: JudgeEdges, root: string): Safe<Merge, CrushError> => {
  if (existsSync(refusedMarkerOf(crushFolderOf(root)))) return failed('the judge phase was refused, so this run has no parts to merge')
  const plan = edges.getPlan()
  const runs = edges.getJudged({ withHits: false })
  const merged = mergedOf(runs.map(({ verdicts }) => verdicts))
  const statusOf = new Map([...merged].map(([key, { status }]) => [key, status]))
  // A hold an edit lifted is lifted here, before verify, so its crush is a candidate again unless a wider crush takes its point, and the report holds it back again if a test still fails with it.
  // A lifted hold's old evidence is stale: the crush is judged against the tests that exist now.
  const basis = holdBasisOf({ sources: plan.files, tests: runs })
  const held = new Set(heldAfter(edges.getHolds(), [], statusOf, () => basis).map(({ key }) => key))
  const crushes = plan.files.flatMap(({ crushes: each }) => each.map(({ key, point, forced, start, edits }) => ({ key, point, forced, start, edits: edits.map(({ start: from, end }) => ({ start: from, end })) })))
  // A justified crush stays in the code, so collapse never applies it and verify never forces it.
  const { all } = siteQuestionsOf(judgedSitesOf(plan.files, merged), held, new Set(), functionsOf(plan.files, runs))
  const { data: entries, error: justifyError } = readJustifications(runs)
  if (justifyError) return { data: null, error: justifyError }
  const { accepted } = justifiedOf({ entries, questions: all, sourceHashes: new Map(plan.files.map(({ path, hash }) => [path, hash])), bases: verdictBasesOf(runs) })
  const acceptedIds = new Set(accepted.map(({ id }) => id))
  const justified = new Set(all.filter(({ id, kind }) => kind === 'crush' && acceptedIds.has(id)).flatMap(({ sites }) => sites))
  const candidates = candidatesOf(crushes, statusOf, held.union(justified))
  // The report rests its holds on the basis this phase chose candidates under, since a source edited mid-run changes the plan between them.
  edges.setCandidates(candidates, basis)
  const saveHolds = (): void => {
    const candidateHash = candidatesHashOf(candidates)
    const drops = edges
      .getVerified()
      .filter(({ candidates: checked }) => checked === candidateHash)
      .flatMap(({ dropped }) => dropped)
    const dropped = new Set(drops.map(({ key }) => key))
    const falling = new Set(candidates.filter(({ key }) => !dropped.has(key)).map(({ key }) => key))
    const clashes = plan.files.flatMap(({ path, hash, crushes }) => {
      const fallen = crushes.filter(({ key }) => falling.has(key))
      const file = join(root, path)
      if (!fallen.length || !existsSync(file)) return []
      const source = readFileSync(file, 'utf8')
      if (hashOf(source) !== hash) return []
      const collapse = collapsedOf({ path, source, fallen: fallen.map(({ edits, dedents }) => ({ edits, dedents })) })
      return [...collapse.clashed, ...collapse.broken].flatMap((index) => {
        const key = fallen[index]?.key
        return key ? [{ key, tests: [] }] : []
      })
    })
    edges.setHolds(heldAfter(edges.getHolds(), [...drops, ...clashes], statusOf, () => basis))
  }
  return { data: { candidates: candidates.length, held: held.size, justified: justified.size, saveHolds }, error: null }
}
