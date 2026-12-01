// The item at an index a list always holds, as a position its own code numbered.
export const itemAt = <T>(list: readonly T[], index: number): T => {
  const item = list[index]
  if (item === undefined) throw new Error(`no item at ${index} of ${list.length}`)
  return item
}

// The value under a key a map always holds, as a node or id its own code indexed, named in the refusal by what the key stands for.
export const entryAt = <K, V>(map: ReadonlyMap<K, V>, key: K, name: string): V => {
  const value = map.get(key)
  if (value === undefined) throw new Error(`no entry for ${name}`)
  return value
}

// The value under a key a record always holds, as an id its own code wrote.
export const valueAt = <T>(record: Readonly<Record<string, T>>, key: string): T => {
  const value = Object.hasOwn(record, key) ? record[key] : undefined
  if (value === undefined) throw new Error(`no value under ${key}`)
  return value
}

// A value a caller knows is set, as a loop's test a decision was made from.
export const present = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error('no value where one was known to be set')
  return value
}
