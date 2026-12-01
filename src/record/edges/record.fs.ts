import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'

export const recordFileExists = (path: string): boolean => existsSync(path)

export const removeRecordFile = (path: string): void => rmSync(path, { force: true })

export const ensureRecordFolder = (path: string): void => {
  mkdirSync(dirname(path), { recursive: true })
}
