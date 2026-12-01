export const sharesOf = (items: number[]): number[] => {
  const total = items.reduce((sum, each) => sum + each, 0)
  return items.map((item) => item / total)
}
