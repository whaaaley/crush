// oxlint-disable typescript/no-unsafe-argument, typescript/no-unsafe-assignment, typescript/no-unsafe-return -- this file handles values the code under test makes, passes or throws, which no static type names
import { itemAt, present } from '../../utils/lookup.ts'

export type Holder = Record<string, unknown> | unknown[]

// Only an array or a plain object holds fields an edit walks into; a Set, Map, Date or class instance is one value, so an edit never turns it into a plain object no typed caller could pass.
export const isHolder = (value: unknown): value is Holder => {
  if (Array.isArray(value)) return true
  if (typeof value !== 'object' || value === null) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

export const fieldOf = (holder: unknown, key: string): unknown => {
  if (!isHolder(holder)) return undefined
  const field: unknown = Reflect.get(holder, key)
  return field
}

// What a run read of a value, as a tree mirroring the value: the keys read at each object, and the objects reached through them.
export type ReadNode = { keys: Set<string>; children: Map<string, ReadNode>; proxy: unknown }

export const readsOf = (value: object, run: (proxied: object) => unknown): ReadNode => {
  const wrap = (target: object): ReadNode => {
    const node: ReadNode = { keys: new Set(), children: new Map(), proxy: undefined }
    node.proxy = new Proxy(target, {
      get: (object, key): unknown => {
        const inner: unknown = Reflect.get(object, key)
        if (typeof key !== 'string') return inner
        node.keys.add(key)
        if (!isHolder(inner)) return inner
        let child = node.children.get(key)
        if (!child) {
          child = wrap(inner)
          node.children.set(key, child)
        }
        return child.proxy
      },
    })
    return node
  }
  const root = wrap(value)
  run(Object(root.proxy))
  return root
}

// The reads of two runs over one shape, as one tree.
export const merged = (a: ReadNode | undefined, b: ReadNode | undefined): ReadNode | undefined => {
  if (!a || !b) return a ?? b
  const node: ReadNode = { keys: new Set([...a.keys, ...b.keys]), children: new Map(), proxy: undefined }
  // A key both trees reached merges once per tree, which gives the same child again.
  for (const key of [...a.children.keys(), ...b.children.keys()]) node.children.set(key, present(merged(a.children.get(key), b.children.get(key))))
  return node
}

export type Path = string[]

// The path to every number and string a run read.
export const leafPathsOf = (value: unknown, node: ReadNode, path: Path, found: Path[]): Path[] => {
  for (const key of node.keys) {
    const inner = fieldOf(value, key)
    if (typeof inner === 'number' || typeof inner === 'string') {
      if (key !== 'length') found.push([...path, key])
    } else {
      // A run that read a holder entered it, so only a holder has a child.
      const child = node.children.get(key)
      if (child) leafPathsOf(inner, child, [...path, key], found)
    }
  }
  return found
}

export const valueAtPath = (value: unknown, path: Path): unknown => {
  let at = value
  for (const key of path) at = fieldOf(at, key)
  return at
}

export const copyOf = (value: unknown): Holder => (Array.isArray(value) ? value.slice() : { ...Object(value) })

// A value with the field at a path replaced, copying only the objects along the path.
export const withAt = (value: unknown, path: Path, depth: number, change: (holder: unknown, key: string) => unknown): Holder => {
  const key = itemAt(path, depth)
  const copy = copyOf(value)
  Reflect.set(copy, key, depth === path.length - 1 ? change(value, key) : withAt(fieldOf(value, key), path, depth + 1, change))
  return copy
}

export const isIndex = (key: string): boolean => !Number.isNaN(Number(key))

// The nearest named holder, with a top-level argument index as the fallback for a positional seed.
export const holderKeyOf = (path: Path): string => {
  let holderKey = path[0] ?? ''
  for (const each of path) if (!isIndex(each)) holderKey = each
  return holderKey
}

export const sizeOf = (value: unknown): number => {
  const root: object = Object(value)
  const stack = [{ value: root, fields: Object.values(root).values() }]
  const ancestors = new Set([root])
  let size = 1
  while (stack.length) {
    const frame = itemAt(stack, stack.length - 1)
    const field = frame.fields.next()
    if (field.done) {
      ancestors.delete(frame.value)
      stack.pop()
      continue
    }

    size++
    const inner: unknown = field.value
    if (!isHolder(inner)) continue
    // Only ancestors form a cycle. A shared field still counts at each place it occurs.
    if (ancestors.has(inner)) return Infinity
    ancestors.add(inner)
    stack.push({ value: inner, fields: Object.values(inner).values() })
  }
  return size
}

export const keysOf = (value: unknown): string[] => Object.keys(Object(value))
