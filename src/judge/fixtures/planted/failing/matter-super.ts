export class Label {
  text(value: number): string {
    return String(value)
  }
}

export class PaddedLabel extends Label {
  override text(value: number): string {
    if (value === 0) return '0'
    return super.text(value)
  }
}

export const show = (value: number): string => new PaddedLabel().text(value)
