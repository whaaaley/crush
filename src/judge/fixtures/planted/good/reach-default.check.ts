import { describe as group, expect, it } from 'vite-plus/test'
import { greeting } from './reach-default.ts'

group("greetings", () => {
  it('no name greets a friend', async () => {
    expect(await (greeting)(...([] as const))).toEqual('hello friend')
  })

  it('a name is greeted', async () => {
    expect(await (greeting)(...(['Bo'] as const))).toEqual('hello Bo')
  })
})
