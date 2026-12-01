import { accessSync } from 'node:fs'
import { join } from 'node:path'
import { safe } from '../../utils/safe.ts'

const isMissing = (error: Error | null): boolean => {
  if (!error) return false
  if ('code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return true
  throw error
}

export const isPartPathMissing = (root: string, path: string): boolean => isMissing(safe(() => accessSync(join(root, path))).error)
