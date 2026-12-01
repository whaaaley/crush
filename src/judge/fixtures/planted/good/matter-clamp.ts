export const fee = (amount: number): number => {
  if (amount > 100) return amount * 0.1
  return 5
}
