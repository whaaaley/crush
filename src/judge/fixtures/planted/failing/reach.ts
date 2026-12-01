const divide = (n: number, d: number): number => {
  if (d === 0) throw new Error('division by zero')
  return n / d
}

export const ratio = (n: number, d: number): number => {
  if (d === 0) throw new Error('division by zero')
  return divide(n, d)
}
