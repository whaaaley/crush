export type Line = { price: number; count: number }

export const priceOf = (lines: Line[]) => lines.reduce((sum, line) => sum + line.price * line.count, 0)

export const countOf = (lines: Line[]) => lines.reduce((sum, line) => sum + line.count, 0)

export const totalsOf = (lines: Line[]) => {
  const price = priceOf(lines)
  const count = countOf(lines)
  return { price, count }
}
