type Price = { price: number; member: boolean; coupon: string | null }
export const discount = (input: Price): number => {
  const { price, member, coupon } = input
  if (price < 0) throw new Error('price must not be negative')
  if (price === 0) return 0
  let rate = 1
  if (member) rate *= 0.9
  if (coupon) {
    if (coupon === 'HALF') rate *= 0.5
    else if (coupon === 'NONE') rate *= 1
    else rate *= 1
  }

  return Math.round(price * rate * 100) / 100
}
