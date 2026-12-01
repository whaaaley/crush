export const build = (size: number): number => {
  const scaled = size * 10
  return scaled
}

export const handlers = {
  timeout: (): { status: string } => ({ status: 'idle' }),
  reset: (): { status: string } => ({ status: 'idle' }),
}

export const close = (log: string[]): number => log.push('closed')

export const tally = (count: number): number => count * 2

export const shared = (size: number): boolean => size > 2
