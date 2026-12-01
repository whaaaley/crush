export const labelsOf = (items: number[], isLoud: boolean): string[] => items.map((item) => isLoud ? `${item}!` : `${item}`)
