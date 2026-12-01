export class Thermostat {
  target: number
  constructor(target: number) {
    this.target = target
  }

  action(reading: number): string {
    if (reading < this.target) return 'heat'
    if (reading > this.target) return 'cool'
    return 'hold'
  }

  static sign(value: number): string {
    if (value < 0) return 'negative'
    return 'positive'
  }
}
