export const isAdult = (age: number): boolean => age >= 18

export const initial = (text: string | null): string => {
  if (text === null) return '?'
  if (text === '') return '-'
  return text.slice(0, 1).toUpperCase()
}
