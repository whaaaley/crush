export const isAdult = (age: number): boolean => {
  if (age >= 18) return true
  return false
}

export const safeUpper = (text: string | null): string => {
  if (text === null) return ''
  if (text === '') return ''
  return text.toUpperCase()
}
