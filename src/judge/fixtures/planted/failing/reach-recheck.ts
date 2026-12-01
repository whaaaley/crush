export const bucket = (x: number): string => {
  if (x > 10) {
    if (x > 5) return 'big'
    return 'medium'
  }

  return 'small'
}
