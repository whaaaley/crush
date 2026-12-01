import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { drizzle, type NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import { migrate } from 'drizzle-orm/node-sqlite/migrator'
import { meta } from '../../crush.tables.ts'
import { CrushError, failed } from '../../utils/errors.ts'
import { safe, type Safe } from '../../utils/safe.ts'
import { ensureRecordFolder, recordFileExists, removeRecordFile } from './record.fs.ts'
import { unreadableRecordOf } from '../../judge/refusals.ts'

// The record's shape; a record of any other version is deleted and rebuilt, since every row can be recorded again.
export const recordVersion = '57'

// How long a connection waits on the record while another holds its write lock, as every test file's worker writes its own part at once.
const busyMs = 30_000

const migrationsFolder = join(import.meta.dirname, '../../../migrations/main')

// SQLite binds at most this many parameters in one statement, so a list write splits its rows at it.
const parameterLimit = 32_766

const versionOf = (path: string): string | null => {
  if (!recordFileExists(path)) return null
  using database = new DatabaseSync(path, { readOnly: true, timeout: busyMs })
  const found = database.prepare("select name from sqlite_master where type = 'table' and name = 'meta'").get()
  const row = found ? database.prepare('select version from meta').get() : undefined
  return typeof row?.version === 'string' ? row.version : null
}

// A connection with write-ahead logging, so readers never block the writer, and its foreign keys enforced, so a part's rows go with it.
// The path that opens a record in memory alone, as crush's own tests do, so a test touches no disk.
export const memoryPath = ':memory:'

export type Record = NodeSQLiteDatabase & { $client: DatabaseSync; [Symbol.dispose]: () => void }

export type WriteTransaction = Parameters<Parameters<Record['transaction']>[0]>[0]

export type Reader = Pick<Record, 'select'>

export type MeasureWrite = <T>(write: () => T) => T

export const measureWritesOf = (speed: { writes: number }): MeasureWrite => {
  return (write) => {
    const started = performance.now()
    try {
      return write()
    } finally {
      speed.writes += performance.now() - started
    }
  }
}

export const writeDirectly: MeasureWrite = (write) => write()

// A record commits through the write-ahead log, syncing at its checkpoints rather than on every commit, since crush rebuilds a record it loses from the project's files.
const connect = (path: string): Record => {
  const client = new DatabaseSync(path, { timeout: busyMs })
  client.exec('pragma journal_mode = wal')
  client.exec('pragma synchronous = normal')
  client.exec('pragma foreign_keys = on')
  return Object.assign(drizzle({ client }), { [Symbol.dispose]: () => client.close() })
}

// Opens the record at `path`, rebuilding it first when it holds another version, and migrates it; only one process may do this at a time.
export const openRecord = (path: string): Record => {
  // A record in memory starts empty, so only a file is checked for its version and given a folder.
  if (path !== memoryPath) {
    if (versionOf(path) !== recordVersion) removeRecordFile(path)
    ensureRecordFolder(path)
  }

  const db = connect(path)
  migrate(db, { migrationsFolder })
  db.insert(meta)
    .values({ version: recordVersion, createdAt: new Date(Temporal.Now.instant().epochMilliseconds) })
    .onConflictDoNothing()
    .run()
  return db
}

// Opens a record another process already opened and migrated, as a test file's worker does, refusing one of another version or none at all.
export const openCurrentRecord = (path: string): Safe<Record, CrushError> => {
  const version = versionOf(path)
  if (version !== recordVersion) return failed(staleOf(path, version))
  return { data: connect(path), error: null }
}

const staleOf = (path: string, version: string | null): string => `the record at ${path} is ${version ? `version ${version}` : 'missing'}, not version ${recordVersion}; \`vp run record\` rebuilds it`

// The read-only connection sets no pragma, as reporting must leave the record as it was.
export const openReadOnlyRecord = (path: string): Safe<Record, CrushError> => {
  const { data: version, error: versionError } = safe(() => versionOf(path))
  if (versionError) return failed(unreadableRecordOf({ path, message: versionError.message }))
  if (version !== recordVersion) return failed(staleOf(path, version))
  const open = (): Record => {
    const client = new DatabaseSync(path, { readOnly: true, timeout: busyMs })
    return Object.assign(drizzle({ client }), { [Symbol.dispose]: () => client.close() })
  }
  const { data, error } = safe(open)
  return error ? failed(unreadableRecordOf({ path, message: error.message })) : { data, error: null }
}

export const readCurrentRecord = <T>(path: string, read: (record: Record) => T): Safe<T, CrushError> => {
  const { data: opened, error: openError } = openReadOnlyRecord(path)
  if (openError) return { data: null, error: openError }
  using record = opened
  const readOnce = (): T => read(record)
  const { data, error } = safe(readOnce)
  if (error) return failed(unreadableRecordOf({ path, message: error.message }))
  return { data, error: null }
}

// A list's rows in the fewest inserts SQLite binds, each row's fields counted as its parameters.
export const chunksOf = <T extends object>(rows: readonly T[]): T[][] => {
  const [first] = rows
  if (!first) return []
  const size = Math.floor(parameterLimit / Object.keys(first).length)
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, at) => rows.slice(at * size, (at + 1) * size))
}
