// oxlint-disable typescript/no-unsafe-assignment, typescript/no-unsafe-return -- this file handles values the code under test makes, passes or throws, which no static type names
import { relative } from 'node:path'
import { types } from 'node:util'
import { z } from 'zod'
import { safe } from '../utils/safe.ts'

// What stands in for a value the record cannot hold as it was, as a callback, a class instance or a cycle.
export const uncloned = Symbol.for('crush:uncloned')

// A value plain JSON cannot hold, written with a reserved `$crush` tag.
const taggedInput = z.discriminatedUnion('$crush', [
  z.object({ $crush: z.literal('undefined') }),
  z.object({ $crush: z.literal('uncloned') }),
  z.object({ $crush: z.literal('bigint'), value: z.string() }),
  z.object({ $crush: z.literal('number'), value: z.enum(['NaN', 'Infinity', '-Infinity', '-0']) }),
  z.object({ $crush: z.literal('date'), value: z.number() }),
  z.object({ $crush: z.literal('map'), entries: z.array(z.tuple([z.unknown(), z.unknown()])) }),
  z.object({ $crush: z.literal('set'), values: z.array(z.unknown()) }),
])

// The objects visited by one snapshot and how many more it may walk.
type Walk = { seen: Set<object>; left: number; plainCrypto: WeakSet<object> | undefined }
const { isKeyObject, isCryptoKey } = types
const brandChecks = Object.values(types).filter((check) => check !== isKeyObject && check !== isCryptoKey)

const numberOf = (value: number): unknown => {
  if (Object.is(value, -0)) return { $crush: 'number', value: '-0' }
  return Number.isFinite(value) ? value : { $crush: 'number', value: String(value) }
}

// Each item as data, or `uncloned` when any one cannot be.
const itemsOf = (items: readonly unknown[], walk: Walk): unknown[] | typeof uncloned => {
  const data: unknown[] = []
  for (const item of items) {
    const each = dataOf(item, walk)
    if (each === uncloned) return uncloned
    data.push(each)
  }

  return data
}

const isReplayableField = (descriptor: PropertyDescriptor | undefined): descriptor is PropertyDescriptor => {
  return descriptor !== undefined && 'value' in descriptor && descriptor.enumerable === true && descriptor.writable === true && descriptor.configurable === true
}

// A snapshot walks many small objects, so each key's descriptor is read alone in one pass rather than built with every other at once.
const ownFieldsOf = (value: object): [string, PropertyDescriptor | undefined][] | null => {
  const fields: [string, PropertyDescriptor | undefined][] = []
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key === 'symbol' || key === '$crush') return null
    fields.push([key, Object.getOwnPropertyDescriptor(value, key)])
  }

  return fields
}

// Plain fields must decode with the same key and default descriptor.
const fieldsOf = (value: object, walk: Walk): unknown => {
  const fields = ownFieldsOf(value)
  if (!fields) return uncloned
  for (const field of fields) {
    const descriptor = field[1]
    if (!isReplayableField(descriptor)) return uncloned
    const each = dataOf(descriptor.value, walk)
    if (each === uncloned) return uncloned
    const snapshotField: [string, unknown] = field
    snapshotField[1] = each
  }

  return Object.fromEntries(fields)
}

const arrayDataOf = (value: unknown[], walk: Walk): unknown => {
  const length = Object.getOwnPropertyDescriptor(value, 'length')
  if (!length?.writable || Reflect.ownKeys(value).length !== value.length + 1) return uncloned
  const data: unknown[] = []
  for (let index = 0; index < value.length; index++) {
    const field = Object.getOwnPropertyDescriptor(value, index)
    if (!isReplayableField(field)) return uncloned
    const item = dataOf(field.value, walk)
    if (item === uncloned) return uncloned
    data.push(item)
  }
  return data
}

const objectDataOf = (value: object, walk: Walk): unknown => {
  const prototype = Object.getPrototypeOf(value)
  if (Array.isArray(value)) return prototype === Array.prototype ? arrayDataOf(value, walk) : uncloned
  if (prototype === Object.prototype) {
    // An ordinary prototype can conceal a built-in's internal data.
    if (isBranded(value, walk.plainCrypto)) return uncloned
    return fieldsOf(value, walk)
  }
  if (Reflect.ownKeys(value).length) return uncloned

  // A built-in's own prototype refuses a subclass a replay would lose, and its brand check refuses an object that only borrows that prototype.
  if (prototype === Date.prototype && types.isDate(value)) {
    const time = value.getTime()
    return Number.isFinite(time) ? { $crush: 'date', value: time } : uncloned
  }
  if (prototype === Map.prototype && types.isMap(value)) {
    // Finish copying the iteration before inspecting any key or value.
    const pairs = [...value]
    const entries: [unknown, unknown][] = []
    for (const [key, item] of pairs) {
      const savedKey = dataOf(key, walk)
      if (savedKey === uncloned) return uncloned
      const savedItem = dataOf(item, walk)
      if (savedItem === uncloned) return uncloned
      entries.push([savedKey, savedItem])
    }
    return { $crush: 'map', entries }
  }

  if (prototype === Set.prototype && types.isSet(value)) {
    const values = itemsOf([...value], walk)
    return values === uncloned ? uncloned : { $crush: 'set', values }
  }

  return uncloned
}

const dataOf = (value: unknown, walk: Walk): unknown => {
  if (value === undefined) return { $crush: 'undefined' }
  if (typeof value === 'bigint') return { $crush: 'bigint', value: String(value) }
  if (typeof value === 'number') return numberOf(value)
  if (typeof value === 'function' || typeof value === 'symbol') return uncloned
  if (typeof value !== 'object' || value === null) return value
  // Reading a proxy runs its traps, which can see the read, as a test watching which fields its code reads does, so a proxy is never read.
  // See "Capture refuses values a replay would change" in the decision log.
  // Decoding would lose non-extensibility or shared identity, so these values cannot round-trip.
  if (types.isProxy(value) || !Object.isExtensible(value)) return uncloned
  if (walk.seen.has(value) || walk.left === 0) return uncloned
  walk.left -= 1
  walk.seen.add(value)
  return objectDataOf(value, walk)
}

// The most objects one snapshot walks, so a call passed a large structure costs a bounded walk and keeps none of it.
export const snapshotLimit = 4096

const isBranded = (value: object, plainCrypto: WeakSet<object> | undefined): boolean => {
  if (brandChecks.some((check) => check(value))) return true
  if (plainCrypto?.has(value)) return false
  if (isKeyObject(value) || isCryptoKey(value)) return true
  plainCrypto?.add(value)
  return false
}

const snapshotWith = (value: unknown, plainCrypto?: WeakSet<object>): unknown => {
  const { data, error } = safe(() => dataOf(value, { seen: new Set(), left: snapshotLimit, plainCrypto }))
  return error ? uncloned : data
}

const snapshotsWith = (args: ArrayLike<unknown>, plainCrypto?: WeakSet<object>): unknown[] => {
  const walk: Walk = { seen: new Set(), left: snapshotLimit, plainCrypto }
  return Array.from(args, (arg) => {
    const { data, error } = safe(() => dataOf(arg, walk))
    return error ? uncloned : data
  })
}

// A value as the JSON data the record keeps, taken as it is now so a later change to it cannot reach the record, or `uncloned` where JSON cannot hold it as it was.
// A proxy's trap may throw while it is read, which leaves the value uncloned rather than failing the call it was passed to.
export const snapshotOf = (value: unknown): unknown => snapshotWith(value)

// Arguments can share references with each other, so snapshot them with the same walk.
export const snapshotsOf = (args: ArrayLike<unknown>): unknown[] => snapshotsWith(args)

type Snapshotter = { snapshotOf: typeof snapshotOf; snapshotsOf: typeof snapshotsOf }

// Node's crypto brands come from internal slots. Reuse only negative checks and always read the value's fields and prototype afresh.
export const snapshotterOf = (plainCrypto: WeakSet<object>): Snapshotter => ({
  snapshotOf: (value) => snapshotWith(value, plainCrypto),
  snapshotsOf: (args) => snapshotsWith(args, plainCrypto),
})

const unclonedTag = { $crush: 'uncloned' }

// A snapshot, or an argument list of snapshots, as the JSON the record stores, each uncloned one tagged as such.
export const encodedOf = (data: unknown): string => {
  if (data === uncloned) return JSON.stringify(unclonedTag)
  return JSON.stringify(Array.isArray(data) ? data.map((item) => (item === uncloned ? unclonedTag : item)) : data)
}

const valueOf = (data: unknown): unknown => {
  if (Array.isArray(data)) return data.map(valueOf)
  if (typeof data !== 'object' || data === null) return data
  const { data: tagged, error } = taggedInput.safeParse(data)
  if (error) return Object.fromEntries(Object.entries(data).map(([key, item]) => [key, valueOf(item)]))
  switch (tagged.$crush) {
    case 'undefined':
      return undefined
    case 'uncloned':
      return uncloned
    case 'bigint':
      return BigInt(tagged.value)
    case 'number':
      return Number(tagged.value)
    case 'date':
      return new Date(tagged.value)
    case 'map':
      return new Map(tagged.entries.map(([key, item]) => [valueOf(key), valueOf(item)]))
    case 'set':
      return new Set(tagged.values.map(valueOf))
  }
}

// A stored snapshot back as the value it was taken from, with `uncloned` where none was kept.
export const decodedOf = (json: string): unknown => valueOf(JSON.parse(json))

// Matches one stack frame's location, as `at name (/path/file.ts:4:11)` or `at /path/file.ts:4:11`, capturing the path and line.
export const framePattern = /^\s*at (?:.*\()?(.+?):(\d+):\d+\)?$/

// Matches the `file://` scheme a module frame's path starts with, which a path from the root leaves off.
export const fileUrlPattern = /^file:\/\//

type ThrowSiteInput = { stack: string; root: string }

// Where a throw came from in the project, as `path:line` from the root, its first stack frame under the root and outside its dependencies, or null for one with none.
// Instrumenting moves columns and keeps lines, so the column is dropped.
export const throwLocationOf = ({ stack, root }: ThrowSiteInput): { file: string; line: number } | null => {
  for (const line of stack.split('\n')) {
    const matched = framePattern.exec(line)
    if (!matched) continue
    const [, path = '', at = ''] = matched
    const from = relative(root, path.replace(fileUrlPattern, ''))
    if (from.startsWith('..') || from === path || from.split('/').includes('node_modules')) continue
    return { file: from, line: Number(at) }
  }

  return null
}

export const throwSiteOf = (input: ThrowSiteInput): string | null => {
  const location = throwLocationOf(input)
  return location && `${location.file}:${location.line}`
}
