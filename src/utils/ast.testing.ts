import { assert } from 'vite-plus/test'
import { parse, type Parsed } from './ast.ts'

// A source a test writes to parse, failing that test with the parser's message when it does not.
export const parsedOf = (source: string, path: string): Parsed => {
  const { data, error } = parse(source, path)
  assert(data, error?.message)
  return data
}
