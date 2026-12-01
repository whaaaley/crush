export const shout = (name: string): string => {
  if (!name) throw new Error('name is required')
  return name.toUpperCase()
}
