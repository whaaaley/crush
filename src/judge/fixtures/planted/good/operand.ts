export const canShip = (stock: boolean, paid: boolean): boolean => {
  if (stock && paid) return true
  return false
}
