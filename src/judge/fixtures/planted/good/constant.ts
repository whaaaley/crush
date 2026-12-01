export const describe = (code: string): string => {
  if (code === 'A' || code === 'B') return 'early'
  return 'late'
}
