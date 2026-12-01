export const average = (items: number[]): number => {
  if (!items.length) return 0
  return items.reduce((sum, item) => sum + item, 0) / items.length
}
