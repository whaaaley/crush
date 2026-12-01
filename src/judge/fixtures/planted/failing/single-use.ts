const isHeavy = (weight: number) => weight > 10

export const labelOf = (weight: number) => isHeavy(weight) ? 'heavy' : 'light'
