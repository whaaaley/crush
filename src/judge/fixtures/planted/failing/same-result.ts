export const label = (name: string, age: number): string => {
  if (!name) return ''
  if (age < 0) return ''
  return `${name} (${age})`
}
