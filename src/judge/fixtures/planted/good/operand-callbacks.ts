export const positives = (items: number[]): number[] => items.filter((item) => item > 0)

export const byMagnitude = (items: number[]): number[] => [...items].sort((left, right) => Math.abs(left) - Math.abs(right))
