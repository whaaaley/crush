import { describe as group, expect, it } from 'vite-plus/test'
import { greet, word } from './string-literal.ts'

group("greetings", () => {
  it('a name is greeted', async () => {
    expect(await (greet)(...(['ann'] as const))).toEqual('hi ann')
  })

  it('an empty name greets nobody', async () => {
    expect(await (greet)(...([''] as const))).toEqual('hi ')
  })
})

group("words", () => {
  it('the greeting word is hi', async () => {
    expect(await (word)(...([] as const))).toEqual('hi')
  })
})
