const shippingOf = (weight: number) => {
  if (weight > 10) return 20
  return 5
}

export const totalOf = (price: number, weight: number) => price + shippingOf(weight)
