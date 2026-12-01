export const splitOf = (items: number[]) => {
  const seen: number[] = []
  const doubled: number[] = []
  for (const item of items) {
    seen.push(item)
    doubled.push(item * 2)
  }

  return { seen, doubled }
}
