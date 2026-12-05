import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { refreshedSourceOf } from '../justify.operations.ts'

const positionInput = z.tuple([z.string()]).rest(z.unknown())

type RefreshEntryInput = {
  root: string
  id: string
  position: string
  basis: string
}

// Writes the printed basis into the one entry naming the id in its test file, answering why when no entry there names it.
export const refreshEntry = ({ root, id, position, basis }: RefreshEntryInput): string | null => {
  const [file] = positionInput.parse(JSON.parse(position))
  const path = join(root, file)
  const refreshed = refreshedSourceOf({ source: readFileSync(path, 'utf8'), path: file, id, basis })
  if (refreshed === null) return `no literal entry in ${file} names it, so set its basis by hand`
  writeFileSync(path, refreshed)

  return null
}
