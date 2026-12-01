export const sizeOf = (size: string): number => {
  switch (size) {
    case 'small':
      return 1
    default:
      return 2
  }
}
