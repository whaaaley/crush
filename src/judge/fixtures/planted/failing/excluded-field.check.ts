import { describe as group, expect, it } from 'vite-plus/test'
import { badge } from './excluded-field.ts'

group("badges", () => {
  it("gives { on: true, class: 'bg-on' }", async () => {
    expect(await (badge)(...([true] as const))).toEqual({ on: true, class: 'bg-on' })
  })

  it("gives { on: false, class: 'bg-off' }", async () => {
    expect(await (badge)(...([false] as const))).toEqual({ on: false, class: 'bg-off' })
  })
})
