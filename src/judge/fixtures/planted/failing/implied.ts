export const shipping = (weight: number): number => {
  let cost = weight > 10 ? 20 : 5
  if (weight > 5) cost += 1
  return cost
}
