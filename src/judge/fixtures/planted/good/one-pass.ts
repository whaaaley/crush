export const countdown = (n: number): number[] => {
  const out: number[] = []
  while (n > 0) {
    out.push(n)
    n--
  }

  return out
}
