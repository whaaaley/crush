export const band = (x: number): number => {
  if (x > 100) return Math.sign(x - 150)
  return Math.sign(50 - x)
}
