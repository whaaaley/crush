export const present = (items: (number | null)[]): (number | null)[] => {
  return items.filter((item) => item !== null && item !== null) // oxlint-disable-line oxc/const-comparisons
}

export const labels = (items: number[]): string[] => items.map((item) => item > 0 ? 'n' : 'n')
