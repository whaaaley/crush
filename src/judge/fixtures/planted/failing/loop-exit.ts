export const nonZero = (ns: number[]): number[] => {
  const kept: number[] = []
  for (const n of ns) {
    if (!n) continue
    kept.push(n)
  }
  return kept
}
