export const grade = (score: number): string => {
  if (score > 89) return 'A'
  if (score > 79) return 'B'
  return 'C'
}
