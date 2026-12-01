import { assert } from 'vite-plus/test'
import type { Safe } from './safe.ts'

// What a result holds, failing the test with the result's error when it holds one.
export const dataOf = <T extends object>({ data, error }: Safe<T>): T => {
  assert(data, error?.message)
  return data
}
