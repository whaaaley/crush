export const total = (prices: number[]): number => {
  let sum = 0
  let index = 0
  while (index < prices.length) {
    sum += Number(prices[index])
    index++
  }

  return sum
}
