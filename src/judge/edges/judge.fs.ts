import { existsSync, globSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { crushFolderOf, refusedMarkerOf } from './vitest.ts'

// A path with every symlink on it followed, as Vite names each file it resolves, or the path itself where nothing is there.
export const realPathOf = (path: string): string => (existsSync(path) ? realpathSync(path) : path)

const refusalPath = (root: string): string => refusedMarkerOf(crushFolderOf(root))

export const hasRefusal = (root: string): boolean => existsSync(refusalPath(root))

export const markRefusal = (root: string): void => writeFileSync(refusalPath(root), '')

export const clearRefusal = (root: string): void => rmSync(refusalPath(root), { force: true })

export const readJudgeSource = (root: string, path: string): string => readFileSync(join(root, path), 'utf8')

export const readJudgeSourceNullable = (root: string, path: string): string | null => {
  const file = join(root, path)
  return statSync(file, { throwIfNoEntry: false })?.isFile() ? readFileSync(file, 'utf8') : null
}

// Keep descriptor use bounded even when a project contains thousands of files.
const sourceReadBatchSize = 32

export const readJudgeSources = async (root: string, paths: Iterable<string>): Promise<Map<string, string>> => {
  const unique = [...new Set(paths)]
  const sources = new Map<string, string>()
  for (let at = 0; at < unique.length; at += sourceReadBatchSize) {
    const batch = unique.slice(at, at + sourceReadBatchSize)
    // oxlint-disable-next-line no-await-in-loop -- the next batch must wait to keep descriptor use bounded
    const texts = await Promise.all(batch.map(async (path) => [path, await readFile(join(root, path), 'utf8')] as const))
    for (const [path, text] of texts) sources.set(path, text)
  }
  return sources
}

// The project's own folders crush never reads for sources: its dependencies, its working files and every hidden folder.
const isSkipped = (name: string): boolean => name === 'node_modules' || name.startsWith('.')

// Every project file under a folder that a test keeps, by its path from the root, in path order.
// A folder below the root holding its own `.git`, a submodule or a nested repository, is another project its own repo tests, so its files are left out.
export const pathsIn = (root: string, folder: string, isKept: (path: string) => boolean, skipsName?: (name: string) => boolean): string[] => {
  return readdirSync(folder)
    .toSorted()
    .flatMap((name) => {
      if (isSkipped(name) || skipsName?.(name)) return []
      const path = join(folder, name)
      if (statSync(path).isDirectory()) return existsSync(join(path, '.git')) ? [] : pathsIn(root, path, isKept, skipsName)
      const at = relative(root, path)
      return isKept(at) ? [at] : []
    })
}

export const resolveEntryPaths = (root: string, entries: string[]): string[] => globSync(entries, { cwd: root })
