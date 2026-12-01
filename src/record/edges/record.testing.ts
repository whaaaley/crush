import { assert } from 'vite-plus/test'
import { getPlan } from './plan.db.ts'
import { openCurrentRecord, type Record, readCurrentRecord } from './record.db.ts'

export type PlannedSite = { kind: string; file: string; owner: string; code: string; replacement: string }

export const plannedSitesOf = (record: Record): Map<string, PlannedSite> => {
  const { files } = getPlan(record)
  const sites = new Map<string, PlannedSite>()
  for (const { path: file, switches, crushes } of files) {
    for (const { key, mutator, owner, code, replacement } of switches) sites.set(key, { kind: mutator, file, owner, code, replacement })
    for (const { key, crush, owner, code, side } of crushes) sites.set(key, { kind: crush, file, owner, code, replacement: side })
  }

  return sites
}

// The current record at a path a test recorded, failing that test with the refusal when it is missing or of another version.
export const currentRecordOf = (path: string): Record => {
  const { data, error } = openCurrentRecord(path)
  assert(data, error?.message)
  return data
}

// One read of the current record at a path a test recorded, failing that test with the refusal when it is missing or of another version.
export const readCurrentOf = <T>(path: string, read: (record: Record) => T): T => {
  const result = readCurrentRecord(path, read)
  assert(result.error === null, result.error?.message)
  return result.data
}
