export const firstKey = (record: Record<string, number>): string => {
  for (const key in record) return key
  return ''
}
