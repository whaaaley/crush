import type { Pools } from './pools.ts'
import type { Random } from './draws.ts'
import { copyOf, fieldOf, type Holder, isIndex, keysOf, type Path, type ReadNode } from './reads.ts'

// The chance in a thousand each free field of the second side is redrawn.
const varyChance = 500

// The chance in a hundred a free array of the second side changes length.
const growChance = 25

// What the second side of a two-run input may differ in: the fields the relation never read, each free number with the value the step draws around, as a tree holding only the branches that reach one.
export type Plan = { numbers: [string, number][]; strings: string[]; children: [string, Plan][]; resizes: string | undefined; free: number }

type TwinInput = { r: Random; pools: Pools; resized: (array: unknown[], key: string, holder?: unknown) => unknown[] }

// The plan of a two-run input's second side, and its variation: the first side with the free fields redrawn, each by a coin, so the relation still holds.
// A two-run input's plan and its variation by that plan.
export type Twin = { planOf: (value: unknown, node: ReadNode | undefined, key: string, path: Path) => Plan | undefined; vary: (value: unknown, plan: Plan, holderKey?: string, holder?: unknown) => unknown }

export const twinOf = ({ r, pools, resized }: TwinInput): Twin => {
  // The path is where the value sits in the input, so its last step names the field a resize keys on.
  const planOf = (value: unknown, node: ReadNode | undefined, key: string, path: Path): Plan | undefined => {
    const field = path.at(-1) ?? key
    const isResizable = Array.isArray(value) && !node?.keys.has('length') && !pools.isTuple(path)
    const plan: Plan = { numbers: [], strings: [], children: [], resizes: isResizable ? field : undefined, free: 0 }
    for (const each of keysOf(value)) {
      const inner = fieldOf(value, each)
      if (typeof inner === 'number') {
        if (!node?.keys.has(each)) plan.numbers.push([each, inner])
      } else if (typeof inner === 'string') {
        if (!pools.isTag(key, each) && !node?.keys.has(each)) plan.strings.push(each)
      } else {
        // Only a holder has fields to free, so a boolean or null plans nothing.
        const child = planOf(inner, node?.children.get(each), isIndex(each) ? key : each, path.concat(each))
        if (child) {
          plan.children.push([each, child])
          plan.free += child.free
        }
      }
    }

    plan.free += plan.numbers.length + plan.strings.length + (plan.resizes === undefined ? 0 : 1)
    return plan.free ? plan : undefined
  }

  const vary = (value: unknown, plan: Plan, holderKey = '', holder?: unknown): unknown => {
    let copy: Holder | undefined
    const set = (key: string, next: unknown): void => {
      copy ??= copyOf(value)
      Reflect.set(copy, key, next)
    }
    for (const [key, current] of plan.numbers) if (r.int(0, 999) < varyChance) set(key, pools.drawNumber(key, current))
    for (const key of plan.strings) if (r.int(0, 999) < varyChance) set(key, pools.drawString(key, fieldOf(value, key), holderKey))
    for (const [key, child] of plan.children) {
      set(key, vary(fieldOf(value, key), child, isIndex(key) ? holderKey : key, value))
    }

    const varied = copy ?? value
    if (plan.resizes !== undefined && Array.isArray(varied) && r.int(0, 99) < growChance) return resized(varied, plan.resizes, holder)
    return varied
  }

  return { planOf, vary }
}
