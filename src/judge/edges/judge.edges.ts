import { getExportCalls } from '../../record/edges/calls.db.ts'
import type { ExportCallOutput } from '../../capture/capture.schema.ts'
import type { ReachEdgeOutput, ReachNodeOutput } from '../../graph/symbols/symbols.schema.ts'
import type { PlanInput } from '../../instrument/instrument.schema.ts'
import { marked, settled } from '../../record/edges/markers.db.ts'
import { getCandidates, getMergeBasis, setCandidates } from '../../record/edges/merge.db.ts'
import { getHolds, setHolds } from '../../record/edges/holds.db.ts'
import { clearRecordedState, getRecordedStateNullable, setJudgedState } from '../../record/edges/judged-state.db.ts'
import { type CapturedPart, clearFileFailure, setFileFailure, clearJudged, getJudged, getNextGeneration, getPartIsAllReusedNullable, getPartStampNullable, type PartStamp, setJudged } from '../../record/edges/parts.db.ts'
import { passEnded, type PassEndInput, type PassWaitInput, setPassEnded } from '../../record/edges/passes.db.ts'
import { getPlan } from '../../record/edges/plan.db.ts'
import { getSiteVerdicts, setSiteVerdicts, type SiteVerdict } from '../../record/edges/site-verdicts.db.ts'
import { getReachEdges, getReachNodes } from '../../record/edges/reach.db.ts'
import { type MeasureWrite, openCurrentRecord, openReadOnlyRecord, type Record, writeDirectly } from '../../record/edges/record.db.ts'
import { clearVerified, getCheckedCandidatesNullable, getVerified, setVerified } from '../../record/edges/verified.db.ts'
import type { CrushError } from '../../utils/errors.ts'
import type { Safe } from '../../utils/safe.ts'
import type { Candidate, Hold, Judged, Verified } from '../judge.schema.ts'
import { getFindings, getSeeds } from '../../explore/edges/explore.db.ts'

// Every read and write the runner and the merge and report phases make on the record, which these edges supply.
export type JudgeEdges = {
  getPlan: (input?: { withRewrites?: boolean }) => PlanInput
  getJudged: (input: { withHits: boolean }) => Judged[]
  getPartStampNullable: (path: string) => PartStamp | null
  getPartIsAllReusedNullable: (path: string) => boolean | null
  getNextGeneration: (path: string) => number
  getSiteVerdicts: (keys: readonly string[]) => Map<string, SiteVerdict>
  setSiteVerdicts: (verdicts: readonly SiteVerdict[]) => void
  getRecordedStateNullable: () => string | null
  setJudgedState: (hash: string) => void
  clearRecordedState: () => void
  setPassEnded: (input: PassEndInput) => void
  passEnded: (input: PassWaitInput) => Promise<Error | null>
  setJudged: (judged: Judged, captured?: CapturedPart) => void
  clearJudged: (path: string) => void
  clearFileFailure: (path: string, ranTests: boolean) => void
  setFileFailure: (path: string, failure: string) => void
  getVerified: () => Verified[]
  getCheckedCandidatesNullable: (path: string) => string | null
  setVerified: (verified: Verified) => CrushError | null
  clearVerified: (path: string) => void
  getCandidates: () => Candidate[]
  setCandidates: (list: Candidate[], basis: string) => void
  getMergeBasis: () => Safe<string, CrushError>
  getHolds: () => Hold[]
  setHolds: (held: Hold[]) => void
  getReachNodes: () => ReachNodeOutput[]
  getReachEdges: () => ReachEdgeOutput[]
  getExportCalls: () => ExportCallOutput[]
  getFindings: () => ReturnType<typeof getFindings>
  getSeeds: () => Map<string, unknown[][]>
  marked: (name: string, work: () => Promise<Error | null>) => Promise<Error | null>
  settled: () => Promise<Error | null>
  [Symbol.dispose]: () => void
}

const judgeEdgesOf = (record: Record, write: MeasureWrite = writeDirectly): JudgeEdges => ({
  getPlan: (input) => getPlan(record, input),
  getJudged: (input) => getJudged(record, input),
  getPartStampNullable: (path) => getPartStampNullable(record, path),
  getPartIsAllReusedNullable: (path) => getPartIsAllReusedNullable(record, path),
  getNextGeneration: (path) => getNextGeneration(record, path),
  getSiteVerdicts: (keys) => getSiteVerdicts(record, keys),
  setSiteVerdicts: (verdicts) => write(() => setSiteVerdicts(record, verdicts)),
  getRecordedStateNullable: () => getRecordedStateNullable(record),
  setJudgedState: (hash) => write(() => setJudgedState(record, hash)),
  clearRecordedState: () => write(() => clearRecordedState(record)),
  setPassEnded: (input) => write(() => setPassEnded(record, input)),
  passEnded: (input) => passEnded(record, input),
  setJudged: (judged, captured) => write(() => setJudged(record, judged, captured)),
  clearJudged: (path) => write(() => clearJudged(record, path)),
  clearFileFailure: (path, ranTests) => write(() => clearFileFailure(record, path, ranTests)),
  setFileFailure: (path, failure) => write(() => setFileFailure(record, path, failure)),
  getVerified: () => getVerified(record),
  getCheckedCandidatesNullable: (path) => getCheckedCandidatesNullable(record, path),
  setVerified: (verified) => write(() => setVerified(record, verified)),
  clearVerified: (path) => write(() => clearVerified(record, path)),
  getCandidates: () => getCandidates(record),
  setCandidates: (list, basis) => write(() => setCandidates(record, list, basis)),
  getMergeBasis: () => getMergeBasis(record),
  getHolds: () => getHolds(record),
  setHolds: (held) => write(() => setHolds(record, held)),
  getReachNodes: () => getReachNodes(record),
  getReachEdges: () => getReachEdges(record),
  getExportCalls: () => getExportCalls(record),
  getFindings: () => getFindings(record),
  getSeeds: () => getSeeds(record),
  marked: (name, work) => marked(record, name, work, undefined, write),
  settled: () => settled(record),
  [Symbol.dispose]: () => record[Symbol.dispose](),
})

export const readJudgeEdges = (path: string): Safe<JudgeEdges, CrushError> => {
  const { data: record, error } = openReadOnlyRecord(path)
  return error ? { data: null, error } : { data: judgeEdgesOf(record), error: null }
}

// The edges over a record another process already opened, as a test file's worker reaches it, refusing one of another version or none at all.
export const openCurrentJudgeEdges = (path: string, write?: MeasureWrite): Safe<JudgeEdges, CrushError> => {
  const { data: record, error } = openCurrentRecord(path)
  if (error) return { data: null, error }
  return { data: judgeEdgesOf(record, write), error: null }
}
