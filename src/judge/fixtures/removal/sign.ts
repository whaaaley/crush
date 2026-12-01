// Matches a sign character.
export const signPattern = /^[+-]$/

// Matches a minus sign.
export const minusPattern = /^-$/

// Matches a plus sign.
export const plusPattern = /^\+$/

export const sign = (n: number): number => {
  if (n > 0) return 1
  return 0
}
