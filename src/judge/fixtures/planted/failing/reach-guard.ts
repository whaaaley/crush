export const grade = (score: number): string => {
  if (score >= 90) return 'A'
  if (score >= 80) return 'B'
  if (score >= 95) return 'A+'
  return 'C'
}
