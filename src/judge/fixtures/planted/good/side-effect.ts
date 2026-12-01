export const announce = (flag: boolean) => {
  if (flag) console.log('flagged')
}

export const tag = (items: number[], flag: boolean) => {
  if (flag) items.push(99)
}
