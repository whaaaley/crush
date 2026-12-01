import { itemAt } from '../../utils/lookup.ts'

// One draw of an integer from min to max inclusive, as the search's outside source of chance hands it over.
export type Draw = (min: number, max: number) => number

// The draws the search makes: an integer in a range, and an item of a list by one such integer.
export type Random = { int: Draw; pick: <T>(items: readonly T[]) => T }

export const drawsOf = (int: Draw): Random => ({ int, pick: (items) => itemAt(items, int(0, items.length - 1)) })
