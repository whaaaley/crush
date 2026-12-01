import { seededDraw } from '../edges/random.ts'
import { drawsOf, type Random } from './draws.ts'

// Draws chosen by a rule over each range asked, keeping each range in order, so a test steers whole kinds of choice at once and states the ranges each choice draws over.
export const ruled = (rule: (min: number, max: number) => number): { random: Random; asked: [number, number][] } => {
  const asked: [number, number][] = []
  const random = drawsOf((min, max) => {
    asked.push([min, max])
    return Math.min(max, Math.max(min, rule(min, max)))
  })
  return { random, asked }
}

// Draws that hand back the given values in turn, refusing one outside the range asked for, with the ranges asked, so a test states which choice each draw makes.
export const recorded = (values: readonly number[]): { random: Random; asked: [number, number][] } => {
  const queue = [...values]
  return ruled((min, max) => {
    const value = queue.shift()
    if (value === undefined) throw new Error(`no scripted draw left for ${min}..${max}`)
    if (value < min || value > max) throw new Error(`scripted draw ${value} outside ${min}..${max}`)
    return value
  })
}

export const scripted = (values: readonly number[]): Random => recorded(values).random

// Draws that always hand back the lowest value asked for, so a test counts the choices a run makes without scripting each.
export const lowest = (): { random: Random; asked: [number, number][] } => ruled((min) => min)

// Seeded draws for a test that needs many and asserts what they can reach rather than any one of them.
export const seeded = (seed: number): Random => drawsOf(seededDraw(seed))
