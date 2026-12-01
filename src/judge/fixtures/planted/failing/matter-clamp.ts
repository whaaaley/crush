export const atLeast = (value: number, low: number): number => {
  if (value < low) value = low
  return Math.max(value, low)
}
