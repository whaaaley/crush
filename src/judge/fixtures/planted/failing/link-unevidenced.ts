import { label } from './same-result.ts'

export const countItems = (items: number[]): number => items.length

export const labelFirst = (names: string[]): string => label(names.join(''), 1)
