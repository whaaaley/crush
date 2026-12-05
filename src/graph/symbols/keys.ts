import { z } from 'zod'
import { safe } from '../../utils/safe.ts'

export const reachFile = z.string().min(1).max(2048)
export const reachName = z.string().max(2048)

const reachKey = z.union([
  z.tuple([z.literal('file'), reachFile]),
  z.tuple([z.literal('namespace'), reachFile]),
  z.tuple([z.literal('export'), reachFile, reachName]),
  z.tuple([z.literal('binding'), reachFile, z.number().int().nonnegative()]),
  z.tuple([z.literal('function'), reachFile, z.number().int().nonnegative()]),
])

export type ReachKey = z.infer<typeof reachKey>

export const encodeReachKey = (key: ReachKey): string => JSON.stringify(key)

export const decodeReachKey = (encoded: string): ReachKey | null => {
  // Text that is no JSON parses to nothing, which the schema refuses like any other wrong shape.
  const { data: decoded } = safe(() => reachKey.safeParse(JSON.parse(encoded)))
  return decoded?.success ? decoded.data : null
}

export const fileKey = (path: string): string => encodeReachKey(['file', path])
export const namespaceKey = (path: string): string => encodeReachKey(['namespace', path])
export const exportKey = (path: string, name: string): string => encodeReachKey(['export', path, name])
export const bindingKey = (path: string, start: number): string => encodeReachKey(['binding', path, start])
export const functionKey = (path: string, start: number): string => encodeReachKey(['function', path, start])
