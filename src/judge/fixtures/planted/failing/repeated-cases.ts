export const taxOf = (price: number) => {
  if (price > 100) return 10
  return 0
}

export const totalOf = (price: number) => price + taxOf(price)
