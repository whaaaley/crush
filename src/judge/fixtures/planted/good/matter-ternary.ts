export const label = (count: number): string => {
  const suffix = count === 1 ? 'item' : 'items'
  return `${count} ${suffix}`
}
