import type { ExportCallOutput } from '../../capture/capture.schema.ts'
import { type Finding, setFindings } from '../../explore/edges/explore.db.ts'
import { getExportCalls } from '../../record/edges/calls.db.ts'
import type { ReachEdgeOutput, ReachNodeOutput } from '../../graph/symbols/symbols.schema.ts'
import { getPlanCodes } from '../../record/edges/plan.db.ts'
import { getReachEdges, getReachNodes } from '../../record/edges/reach.db.ts'
import { openCurrentRecord, readCurrentRecord } from '../../record/edges/record.db.ts'
import type { CrushError } from '../../utils/errors.ts'
import { safe, type Safe } from '../../utils/safe.ts'
import { recordPathOf } from './vitest.ts'

// What another plugin reads and writes of a project's record, as a fuzzer outside crush needs: the captured calls to seed from, the counters to run a call on, and the findings `vp run questions` asks about.
export { countedOn } from '../../explore/edges/explore.ts'
export { state as counters, stateOf } from '../counters.ts'
export type { ExportCallOutput, Finding }

// Every call the record's baseline captured to an exported function, with its arguments and how it ended.
export const capturedCallsOf = (root: string): Safe<ExportCallOutput[], CrushError> => readCurrentRecord(recordPathOf(root), getExportCalls)

type PlannedSource = { path: string; hash: string; code: string }

// The code each source was instrumented with by the last plan, with the hash of the source it was made from.
export const plannedSourcesOf = (root: string): Safe<PlannedSource[], CrushError> => readCurrentRecord(recordPathOf(root), getPlanCodes)

type ReachGraph = { nodes: ReachNodeOutput[]; edges: ReachEdgeOutput[] }

// The record's reach graph: every file, export and function, and which reaches which.
export const reachGraphOf = (root: string): Safe<ReachGraph, CrushError> => readCurrentRecord(recordPathOf(root), (record) => ({ nodes: getReachNodes(record), edges: getReachEdges(record) }))

type SaveFindingsInput = {
  root: string
  plugin: string
  targets: readonly string[]
  findings: Finding[]
}

// Replaces the findings of the named targets with these, which the next questions run asks about, naming the plugin that found each.
export const saveFindings = ({ root, plugin, targets, findings }: SaveFindingsInput): Error | null => {
  const { data: opened, error } = openCurrentRecord(recordPathOf(root))
  if (error) return error
  using record = opened

  return safe(() => setFindings(record, { plugin, targets, findings })).error
}
