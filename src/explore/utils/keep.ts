import type { Random } from './draws.ts'
import { fitsSize } from './guide.ts'

// The most inputs one path's group holds before a new one replaces a member at random.
export const groupLimit = 8

// The highest hit count bucket, past which more passes through a side count as no new side.
const topBucket = 8

// The inputs the search keeps, grouped by the path their run took, so a parent drawn group first gives a rare path as many edits as a common one.
// An input joins the queue when its run takes a decision side, at a hit count bucket, that no earlier input did.
// The kept inputs, their groups, and how an input is kept.
export type KeptInputs = {
  queue: object[]
  groupList: object[][]
  pathOf: (sides: Iterable<string>) => number
  join: (base: object, path: number, always: boolean) => void
  keep: (base: object, path: number, counts: ReadonlyMap<string, number>) => boolean
}

// `onNew` is handed each input kept for a new side, as the pools learn it, and `sizeLimit` is the largest input kept, so kept inputs grow but never without bound.
export const keptInputsOf = (r: Random, onNew: (base: object) => void, sizeLimit: number): KeptInputs => {
  const hashes = new Map<string, { bits: number; hash: number }>()
  const seenOf = (key: string): { bits: number; hash: number } => {
    const had = hashes.get(key) ?? { bits: 0, hash: r.int(-0x80000000, 0x7fffffff) }
    hashes.set(key, had)
    return had
  }

  // Which way a run went, as one number over the sides it took, in any order.
  const pathOf = (sides: Iterable<string>): number => {
    let signature = 0
    for (const key of sides) signature ^= seenOf(key).hash
    return signature
  }

  const queue: object[] = []
  const groups = new Map<number, object[]>()
  const groupList: object[][] = []
  const join = (base: object, path: number, always: boolean): void => {
    const group = groups.get(path)
    if (!group) {
      const made = [base]
      groups.set(path, made)
      groupList.push(made)
    } else if (always || group.length < groupLimit) {
      group.push(base)
    } else {
      group[r.int(0, group.length - 1)] = base
    }
  }

  // Keeps an input by the counts its run left, answering whether it took a side at a bucket no earlier run did.
  const keep = (base: object, path: number, counts: ReadonlyMap<string, number>): boolean => {
    // An input past the limit marks no side seen, so a smaller one taking the same sides is still kept.
    if (!fitsSize(base, sizeLimit)) return false
    let isNew = false
    for (const [key, count] of counts) {
      const had = seenOf(key)
      const bit = 1 << Math.min(topBucket, Math.ceil(Math.log2(count + 1)))
      if (had.bits & bit) continue
      had.bits |= bit
      isNew = true
    }

    if (isNew || !groups.has(path)) join(base, path, false)
    if (isNew) {
      queue.push(base)
      onNew(base)
    }

    return isNew
  }

  return { queue, groupList, pathOf, join, keep }
}
