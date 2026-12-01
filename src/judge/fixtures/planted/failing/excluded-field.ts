const classOf = (on: boolean) => on ? 'bg-on' : 'bg-off'

export const badge = (on: boolean) => ({ on, class: classOf(on) })
