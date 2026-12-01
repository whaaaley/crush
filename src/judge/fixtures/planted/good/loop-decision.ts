export const labelsOf = (items: number[], isLoud: boolean): string[] => {
  const mark = isLoud ? '!' : ''
  return items.map((item) => `${item}${mark}`)
}
