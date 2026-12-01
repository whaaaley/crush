export const label = (a: boolean, b: boolean): string => {
  let text = 'plain'
  if (a) {
    if (b) text = 'both'
  }
  return `${text} ${a}`
}
