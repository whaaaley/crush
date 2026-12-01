export const sharesOf = (items: number[]): number[] => items.map((item) => item / items.reduce((sum, each) => sum + each, 0))
