import { accessSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename } from 'node:path'
import { expect, it, vi } from 'vite-plus/test'
import { clearGoneTestFiles } from './parts.edges.ts'
import { memoryPath, openRecord } from './record.db.ts'

vi.mock('node:fs', { spy: true })

it('aborts cleanup on an access error before deleting any records', () => {
  using record = openRecord(memoryPath)
  record.$client.exec("insert into test_files(path, hash, reused) values ('missing.test.ts', 'old', 0), ('private.test.ts', 'live', 0)")
  const denied = Object.assign(new Error('access denied'), { code: 'EACCES' })
  vi.mocked(accessSync).mockImplementation((path) => {
    throw basename(String(path)) === 'private.test.ts' ? denied : Object.assign(new Error('missing'), { code: 'ENOENT' })
  })
  try {
    expect(() => clearGoneTestFiles(record, tmpdir())).toThrow(denied)
    const paths = record.$client
      .prepare('select path from test_files order by path')
      .all()
      .map(({ path }) => path)
    expect(paths).toEqual(['missing.test.ts', 'private.test.ts'])
  } finally {
    vi.mocked(accessSync).mockRestore()
  }
})
