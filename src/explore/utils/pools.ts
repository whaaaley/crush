// oxlint-disable typescript/no-unsafe-argument -- this file handles values the code under test makes, passes or throws, which no static type names
import type { Random } from './draws.ts'
import { fieldOf, holderKeyOf, isHolder, isIndex, keysOf, type Path } from './reads.ts'
import { entryAt } from '../../utils/lookup.ts'

// The most items one pool keeps under one key, a sample once more arrive.
export const poolLimit = 256

// Of nine number draws, how many take a number known under the field's key, one a step from the current value, and the rest a small number.
const keyedDraws = 3
const fieldKeyOf = (holderKey: string, key: string): string => JSON.stringify([holderKey, key])
export const holderShapeOf = (holder: unknown): string => JSON.stringify(Object.keys(Object(holder)).toSorted())

// What the kept inputs hold, learned from each: strings and numbers by key, tagged objects and array elements by the key of their holder.
// A string field is a tag when at least two labels have shapes exclusive to them. Shared shapes give no evidence either way.
// The pools a search learns from its kept inputs, and the draws it makes from them.
export type Pools = {
  donorsOf: (container: unknown, containerKey: string, key: string) => unknown[]
  elementsOf: (holder: unknown, key: string) => unknown[] | undefined
  isTag: (holderKey: string, key: string) => boolean
  learn: (value: unknown, holderKey: string) => void
  learnInput: (input: object) => void
  learnLengths: (seed: object) => void
  isTuple: (path: Path) => boolean
  forget: () => void
  drawNumber: (key: string, current: number) => unknown
  drawString: (key: string, current: unknown, holderKey?: string) => unknown
}

export const poolsOf = (r: Random): Pools => {
  const stringsAt = new Map<string, string[]>()
  const numbersAt = new Map<string, unknown[]>()
  const donorsAt = new Map<string, { container: unknown; value: unknown }[]>()
  const elementsAt = new Map<string, unknown[]>()
  const remember = <T>(pool: Map<string, T[]>, key: string, item: T): void => {
    const known = pool.get(key)
    if (!known) pool.set(key, [item])
    else if (known.length < poolLimit) known.push(item)
    else known[r.int(0, poolLimit - 1)] = item
  }

  const shapesAt = new Map<string, { byShape: Map<string, string | null>; exclusive: Map<string, number> }>()
  const tags = new Set<string>()
  const noteShape = (id: string, value: string, holder: object): void => {
    const known = shapesAt.get(id) ?? { byShape: new Map<string, string | null>(), exclusive: new Map<string, number>() }
    shapesAt.set(id, known)
    const shape = holderShapeOf(holder)
    const had = known.byShape.get(shape)
    if (had === undefined) {
      known.byShape.set(shape, value)
      known.exclusive.set(value, (known.exclusive.get(value) ?? 0) + 1)
    } else if (had !== null && had !== value) {
      known.byShape.set(shape, null)
      const remaining = entryAt(known.exclusive, had, 'a label with an exclusive shape') - 1
      if (remaining) known.exclusive.set(had, remaining)
      else known.exclusive.delete(had)
    }
    if (known.exclusive.size > 1) tags.add(id)
    else tags.delete(id)
  }

  const isTag = (holderKey: string, key: string): boolean => tags.has(fieldKeyOf(holderKey, key))
  const learn = (value: unknown, holderKey: string, parent?: { container: unknown; key: string }): void => {
    const isArray = Array.isArray(value)
    for (const [key, inner] of Object.entries(Object(value))) {
      if (typeof inner === 'string') {
        const fieldKey = fieldKeyOf(holderKey, key)
        const known = stringsAt.get(fieldKey) ?? []
        if (!known.includes(inner)) known.push(inner)
        stringsAt.set(fieldKey, known)
        if (isArray) continue
        noteShape(fieldKey, inner, Object(value))
        if (parent && tags.has(fieldKey)) remember(donorsAt, fieldKeyOf(holderShapeOf(parent.container), parent.key), { container: parent.container, value })
      } else if (typeof inner === 'number') {
        remember(numbersAt, key, inner)
      } else if (isHolder(inner)) {
        if (Array.isArray(inner)) {
          const elementKey = fieldKeyOf(holderShapeOf(value), key)
          for (const element of inner) if (isHolder(element)) remember(elementsAt, elementKey, element)
        }
        // An array's elements take the array's own place as their container, so a tagged element is swapped only for one from the same field of a matching holder.
        const container = isArray && parent ? parent : { container: value, key }
        learn(inner, isArray || (holderKey !== '' && isIndex(key)) ? holderKey : key, container)
      }
    }
  }

  // The seeds are learned twice, since which fields are tags is known only once every seed has been seen, so every pool but the strings starts again.
  const forget = (): void => {
    for (const pool of [donorsAt, elementsAt, numbersAt]) pool.clear()
  }

  const drawNumber = (key: string, current: number): unknown => {
    const roll = r.int(0, 8)
    const known = numbersAt.get(key)
    if (roll < keyedDraws && known) return r.pick(known)
    return roll === 8 ? current + r.int(-1, 1) : r.int(-8, 8)
  }

  const drawString = (key: string, current: unknown, holderKey = ''): unknown => r.pick(stringsAt.get(fieldKeyOf(holderKey, key)) ?? [current])
  // An input's own fields sit under the root key, the one `holderKeyOf` gives the empty path, so a tag on its top level is known by the same key edits look it up under.
  const learnInput = (input: object): void => learn(input, holderKeyOf([]))

  // An array is a tuple when the seeds hold it at one length at least twice, counting each element of a list at one place, so `[language, ranked]` entries keep their length.
  const lengthsAt = new Map<string, { lengths: Set<number>; count: number }>()
  const placeOf = (path: Path): string => JSON.stringify(path.map((key) => (isIndex(key) ? '*' : key)))
  const learnLengths = (value: object, path: Path = []): void => {
    if (Array.isArray(value)) {
      const place = placeOf(path)
      const known = lengthsAt.get(place) ?? { lengths: new Set<number>(), count: 0 }
      known.lengths.add(value.length)
      known.count++
      lengthsAt.set(place, known)
    }
    for (const [key, inner] of Object.entries(value)) if (isHolder(inner)) learnLengths(inner, path.concat(key))
  }
  const isTuple = (path: Path): boolean => {
    const known = lengthsAt.get(placeOf(path))
    return known !== undefined && known.count > 1 && known.lengths.size === 1
  }
  const elementsOf = (holder: unknown, key: string): unknown[] | undefined => elementsAt.get(fieldKeyOf(holderShapeOf(holder), key))
  const donorsOf = (container: unknown, containerKey: string, key: string): unknown[] => {
    const candidates = donorsAt.get(fieldKeyOf(holderShapeOf(container), key)) ?? []
    // Labels can change as the search learns new shapes, so compare them at draw time.
    const labels = keysOf(container).filter((field) => isTag(containerKey, field))
    return candidates.filter((donor) => labels.every((field) => fieldOf(container, field) === fieldOf(donor.container, field))).map((donor) => donor.value)
  }
  return { donorsOf, elementsOf, isTag, learn, learnInput, learnLengths, isTuple, forget, drawNumber, drawString }
}
