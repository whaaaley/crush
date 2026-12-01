import { leafPathsOf, merged, type Path, type ReadNode, readsOf, sizeOf } from './reads.ts'

// What a run read of a two-run input, with all it read of the second side counted as read of the first, which is the side a kept input holds.
export const firstSideOf = (reads: ReadNode, first: string, second: string): ReadNode => {
  const children = new Map(reads.children)
  const side = merged(children.get(first), children.get(second))
  children.delete(second)
  if (side) children.set(first, side)
  const keys = new Set([...reads.keys].filter((key) => key !== second))
  if (side) keys.add(first)
  return { keys, children, proxy: reads.proxy }
}

// What a relation read of either side of a two-run input, as one tree, which tells the fields the second side must keep.
export const bothSidesOf = (reads: ReadNode, first: string, second: string): ReadNode | undefined => merged(reads.children.get(first), reads.children.get(second))

// The largest input the search keeps, twice the size of its largest seed, so kept inputs grow but never without bound.
export const sizeLimitOf = (seeds: readonly object[]): number => Math.max(0, ...seeds.map((seed) => 2 * sizeOf(seed)))

export const fitsSize = (value: unknown, limit: number): boolean => sizeOf(value) <= limit

// The two keys of a two-run input, its first side and its second.
type Sides = { first: string; second: string }

type ReadPathsInput = { property: (input: object) => unknown; mirrored: (base: object) => object; twin: Sides | undefined }

// The fields a run of the property read of each kept base, the ones an edit can change its run through, read once per base and kept.
export const readPathsOf = ({ property, mirrored, twin }: ReadPathsInput): ((base: object) => Path[]) => {
  const readPaths = new WeakMap<object, Path[]>()
  return (base) => {
    const known = readPaths.get(base)
    if (known) return known
    const reads = readsOf(mirrored(base), (proxied) => property(proxied))
    const paths = leafPathsOf(base, twin ? firstSideOf(reads, twin.first, twin.second) : reads, [], [])
    readPaths.set(base, paths)
    return paths
  }
}

type TwinReadsInput = { twin: Sides & { related: (input: object) => boolean }; mirrored: (base: object) => object }

// What the relation of a two-run input read of either side, for an edited base run mirrored, which the twin plan frees the rest of.
export const twinReadsOf = ({ twin, mirrored }: TwinReadsInput): ((edited: object) => ReadNode | undefined) => {
  return (edited) => bothSidesOf(readsOf(mirrored(edited), twin.related), twin.first, twin.second)
}
