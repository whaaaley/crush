export const evens = (values: number[]): number[] =>
  values.filter((value) => {
    const half = value / 2
    return Number.isInteger(half)
  })
