import { describe as group, expect, it } from 'vite-plus/test'
import { badge } from './excluded-field.ts'

group("badges", () => {
  it('an on badge has the on class', async () => {
    expect(await (badge)(...([true] as const))).toEqual({ on: true, class: 'bg-on' })
  })

  it('an off badge has the off class', async () => {
    expect(await (badge)(...([false] as const))).toEqual({ on: false, class: 'bg-off' })
  })
})
