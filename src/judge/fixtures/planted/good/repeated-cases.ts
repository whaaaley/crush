export const feeOf = (price: number) => {
  if (price < 0) return 0
  if (price > 100) return 10
  return 1
}

export const totalOf = (price: number) => price + feeOf(Math.abs(price))
