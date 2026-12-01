import type { Draw } from '../utils/draws.ts'

const rotated = (word: number, by: number): number => (word << by) | (word >>> (32 - by))

// One step of splitmix32, which spreads a small seed over the four words xoshiro128** needs, since an all-zero state would draw only zeros.
const splitmixOf = (seed: number): (() => number) => {
  let at = seed
  return () => {
    at = (at + 0x9e3779b9) | 0
    let mixed = at
    mixed = Math.imul(mixed ^ (mixed >>> 16), 0x85ebca6b)
    mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35)
    return mixed ^ (mixed >>> 16)
  }
}

// A seeded xoshiro128** over 32-bit words, every operation wrapping as an integer one does, so one seed draws one sequence on every machine.
export const seededDraw = (seed: number): Draw => {
  const spread = splitmixOf(seed)
  let a = spread()
  let b = spread()
  let c = spread()
  let d = spread()
  const next = (): number => {
    const drawn = Math.imul(rotated(Math.imul(b, 5), 7), 9) >>> 0
    const shifted = b << 9
    c ^= a
    d ^= b
    b ^= c
    a ^= d
    c ^= shifted
    d = rotated(d, 11)
    return drawn
  }
  return (min, max) => min + Math.floor((next() / 0x1_0000_0000) * (max - min + 1))
}
