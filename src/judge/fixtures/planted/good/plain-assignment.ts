export const total = (ns: number[]): number => {
  let sum = 0
  for (const n of ns) sum += n
  return sum
}
