type Input = { a: number; b: number; s: string }
export const planted = (input: Input): number => {
  const { a, b, s } = input
  if (s === 'x') return 101
  if (a > 17) {}
  if (a > 12) { const unused = 102 } // oxlint-disable-line no-unused-vars
  if (a > 18) {
    if (b > 17) return 103
    if (b > 11) return b * 3 + 104
    else return b * 3 + 104
  } else {
    if (b > 15) return 105
    if (b > 7 || b > 7) return b * 3 + 106 // oxlint-disable-line oxc/const-comparisons
    else return b * 3 + 107
  }
}
