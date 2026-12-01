import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { checksFile, skipsFolder } from '../parity.operations.ts'
import { type Safe, safe } from '../../utils/safe.ts'

export const readCorpusSource = (path: string): Safe<string> => safe(() => readFileSync(path, 'utf8'))

// Every file the checks read under a folder, following links into linked folders but into each real folder once, so a link back up never loops.
export const corpusFilesOf = (folder: string): string[] => {
  const found: string[] = []
  const walked = new Set<string>()
  const visit = (directory: string): void => {
    const real = realpathSync(directory)
    if (walked.has(real)) return
    walked.add(real)
    for (const name of readdirSync(directory)) {
      if (skipsFolder(name)) continue
      const path = join(directory, name)
      const stat = statSync(path, { throwIfNoEntry: false })
      if (!stat) continue
      if (stat.isDirectory()) visit(path)
      else if (checksFile(name, stat.size)) found.push(path)
    }
  }

  visit(folder)
  return found
}
