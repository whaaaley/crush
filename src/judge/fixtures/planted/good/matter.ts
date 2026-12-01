export const sign = (x: number): number => {
  if (x > 0) return 1
  if (x < 0) return -1
  return 0
}
