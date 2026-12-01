export class Pricer {
  rate: number
  constructor(rate: number) {
    this.rate = rate
  }

  total(amount: number): number {
    if (amount === 0) return 0
    return amount * this.rate
  }

  reset(items: number[]) {
    if (!items.length) items.splice(0)
    items.splice(0)
  }
}
