import { present } from '../../utils/lookup.ts'
import { holderShapeOf, type Pools } from './pools.ts'
import type { Random } from './draws.ts'
import { fieldOf, holderKeyOf, isHolder, keysOf, type Path, valueAtPath, withAt } from './reads.ts'

// The share of each edit kind, out of their sum: a blind redraw, a redraw aimed at what the run read, a splice from a kept input, and an array resized.
const weights = { blind: 3, aimed: 6, splice: 2, resize: 1 }

// The most edits one input takes.
const stackLimit = 3

// Of ten aimed edits, how many redraw every string the run read; the next two redraw each read field by a coin, the rest one read field.
const aimedStrings = 4

type EditsInput = { r: Random; pools: Pools; readPathsOf: (base: object) => Path[]; kept: () => object[] }

// The edits the search makes to a kept input, each drawing from what the kept inputs hold, and never changing the input it edits.
export type Edits = {
  resized: (array: unknown[], key: string, holder?: unknown) => unknown[]
  edit: (base: object) => object
}

export const editsOf = ({ r, pools, readPathsOf, kept }: EditsInput): Edits => {
  const { donorsOf, elementsOf, isTag, isTuple } = pools
  const redrawn = (holder: unknown, at: string, holderKey: string): unknown => {
    const current = fieldOf(holder, at)
    return typeof current === 'number' ? pools.drawNumber(at, current) : pools.drawString(at, current, holderKey)
  }

  const redrawAt = (base: object, path: Path): object => {
    const key = present(path.at(-1))
    const holderPath = path.slice(0, -1)
    const holderKey = holderKeyOf(holderPath)
    if (!isTag(holderKey, key)) return withAt(base, path, 0, (holder, at) => redrawn(holder, at, holderKey))
    // A tag takes a whole object from a matching container in another kept input, an array element's container being the holder of its array.
    let field = holderPath.at(-1)
    let containerPath = holderPath.slice(0, -1)
    while (containerPath.length && Array.isArray(valueAtPath(base, containerPath))) {
      field = containerPath.at(-1)
      containerPath = containerPath.slice(0, -1)
    }
    if (field === undefined) return base
    const donors = donorsOf(valueAtPath(base, containerPath), holderKeyOf(containerPath), field)
    return donors.length ? withAt(base, holderPath, 0, () => r.pick(donors)) : base
  }

  // Redraws one number or string, reached by a walk that takes a key at random at each object, so a shallow field is drawn as often as a whole subtree.
  const editBlind = (base: object): object => {
    const path: Path = []
    let at: unknown = base
    while (isHolder(at)) {
      const holder = at
      const keys = keysOf(holder).filter((key) => fieldOf(holder, key) !== null)
      if (!keys.length) return base
      const key = r.pick(keys)
      path.push(key)
      at = fieldOf(holder, key)
    }

    return typeof at === 'number' || typeof at === 'string' ? redrawAt(base, path) : base
  }

  // Redraws fields the function under test read: one of them, or each by a coin, as a generator draws every one afresh around one case.
  const editRead = (base: object): object => {
    const paths = readPathsOf(base)
    if (!paths.length) return editBlind(base)
    const mode = r.int(1, 10)
    if (mode > aimedStrings + 2) return redrawAt(base, r.pick(paths))
    // Strings alone are redrawn most often, since they name one of a few choices where a number is an index that is easily made invalid.
    const isRedrawn = mode <= aimedStrings ? (path: Path): boolean => typeof valueAtPath(base, path) === 'string' && Boolean(r.int(0, 1)) : (): boolean => r.int(0, 9) < 3
    let next = base
    for (const path of paths) {
      if (isTag(holderKeyOf(path.slice(0, -1)), present(path.at(-1)))) continue
      if (isRedrawn(path)) next = redrawAt(next, path)
    }
    return next
  }

  // Splices at the same path in another kept input when the containing shapes and labels match.
  const splice = (base: object): object => {
    const path: Path = []
    let from: unknown = base
    let to: unknown = r.pick(kept())
    for (;;) {
      const source = from
      const donor = to
      if (holderShapeOf(source) !== holderShapeOf(donor)) return base
      const holderKey = holderKeyOf(path)
      const sourceKeys = keysOf(source)
      if (sourceKeys.some((key) => isTag(holderKey, key) && fieldOf(source, key) !== fieldOf(donor, key))) return base
      const keys = sourceKeys.filter((key) => {
        const fromChild = fieldOf(source, key)
        const toChild = fieldOf(donor, key)
        return isHolder(fromChild) && isHolder(toChild) && Array.isArray(fromChild) === Array.isArray(toChild)
      })
      if (!keys.length) break
      const key = r.pick(keys)
      path.push(key)
      from = fieldOf(source, key)
      to = fieldOf(donor, key)
      if (r.int(0, 2) === 0) break
    }

    if (!path.length) return base
    return withAt(base, path, 0, () => to)
  }

  // Lengthens or shortens one array, a new element being a copy of one of its own or of one a kept input holds at the same key.
  const resized = (array: unknown[], key: string, holder: unknown = { [key]: array }): unknown[] => {
    const next = array.slice()
    if (array.length && r.int(0, 1)) {
      next.splice(r.int(0, array.length - 1), 1)
      return next
    }

    const donors = elementsOf(holder, key)
    const item = array.length && (!donors || r.int(0, 1)) ? array[r.int(0, array.length - 1)] : donors && r.pick(donors)
    if (item !== undefined) next.splice(r.int(0, array.length), 0, item)
    return next
  }
  const resize = (base: object): object => {
    // The array is reached by a walk that stops at one by a coin, sparing a list of them all, and walks on through a tuple.
    const path: Path = []
    let at: unknown = base
    for (;;) {
      const holder = at
      const keys = keysOf(holder).filter((key) => isHolder(fieldOf(holder, key)))
      if (!keys.length) return base
      const key = r.pick(keys)
      path.push(key)
      at = fieldOf(holder, key)
      if (Array.isArray(at) && !isTuple(path) && r.int(0, 1)) break
    }

    return withAt(base, path, 0, (holder, key) => {
      const array = fieldOf(holder, key)
      return Array.isArray(array) ? resized(array, key, holder) : array
    })
  }
  const weightSum = weights.blind + weights.aimed + weights.splice + weights.resize
  const editOnce = (base: object): object => {
    const roll = r.int(1, weightSum)
    if (roll <= weights.blind) return editBlind(base)
    if (roll <= weights.blind + weights.aimed) return editRead(base)
    if (roll <= weights.blind + weights.aimed + weights.splice) return splice(base)
    return resize(base)
  }
  const edit = (base: object): object => {
    let next = editOnce(base)
    for (let more = stackLimit - 1; more > 0 && r.int(0, 1); more--) next = editOnce(next)
    return next
  }

  return { resized, edit }
}
