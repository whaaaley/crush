type Shipment = { weight: number; express: boolean; country: string }

export const shippingCost = (shipment: Shipment): number => {
  const { weight, express, country } = shipment
  if (weight <= 0) throw new Error('weight must be positive')
  let base: number
  if (country === 'US') {
    base = weight > 10 ? 25 : 8
  } else {
    base = weight > 10 ? 60 : 20
  }

  if (express) base *= 2
  return base
}
