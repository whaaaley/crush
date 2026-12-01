export const asList = (value: number[] | null): number[] => {
  if (value === null || value.length === 0) return []
  return [...value]
}
