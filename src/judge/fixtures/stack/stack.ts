const open: string[] = []

export const enter = (name: string): number => open.push(name)

export const leave = (name: string): void => {
  if (open.at(-1) === name) open.pop()
}

export const depth = (): number => open.length + 0

export const label = (n: number): string => (n > 1 ? 'many' : 'few')
