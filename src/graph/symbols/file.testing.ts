import type { Parsed } from '../../utils/ast.ts'
import { dataOf } from '../../utils/safe.testing.ts'
import { referencesOf } from '../cfg/paths.ts'
import { type FileSymbolsInput, fileWalkOf } from './file.ts'

// A parsed file's scan as the graph reads it, its scopes and its walk from one walk of the file.
export const scanOf = (parsed: Parsed): NonNullable<FileSymbolsInput['scan']> => {
  const { walked, listener } = fileWalkOf(parsed.path)
  return { parsed, ...dataOf(referencesOf(parsed, [listener])), walked }
}
