const classOf = (on: boolean) => on ? 'on' : 'off'

export const tagOf = (on: boolean): string => classOf(on).toUpperCase()
