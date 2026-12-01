class Label {
  text(value: number): string {
    return String(value)
  }
}

class SignedLabel extends Label {
  override text(value: number): string {
    if (value < 0) return 'minus ' + super.text(-value)
    return super.text(value)
  }
}

export const show = (value: number): string => new SignedLabel().text(value)
