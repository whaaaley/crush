type Line = { price: number; count: number }

export const totalsOf = (lines: Line[]) => {
  let price = 0
  let count = 0
  for (const line of lines) {
    price += line.price * line.count
    count += line.count
  }

  return { price, count }
}
