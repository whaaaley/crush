export const firstEven = (numbers: number[]): number | undefined => {
  let index = 0
  while (true) {
    if (index === numbers.length) return undefined
    if (Number(numbers[index]) % 2 === 0) return numbers[index]
    index++
  }
}
