export const describe = (code: string): string => {
  if (code === 'A' || code === 'A') return 'alpha' // oxlint-disable-line oxc/const-comparisons
  if (false) return 'legacy' // oxlint-disable-line no-constant-condition
  return 'other'
}
