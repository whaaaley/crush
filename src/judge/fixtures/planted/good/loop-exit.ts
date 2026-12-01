export const evens = (ns: number[]): number[] => {
  const kept: number[] = []
  for (const n of ns) {
    if (n % 2) continue
    kept.push(n)
  }
  return kept
}
