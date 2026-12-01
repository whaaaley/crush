export const shipping = (weight: number, express: boolean): number => {
  let cost = weight > 10 ? 20 : 5
  if (express) cost += 10
  return cost
}
