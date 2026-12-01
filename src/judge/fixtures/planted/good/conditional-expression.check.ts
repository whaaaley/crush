import { describe as group, expect, it } from 'vite-plus/test'
import { label } from './conditional-expression.ts'

group("labels", () => {
  it('a positive value reads true', async () => {
    expect(await (label)(...([1] as const))).toEqual('true')
  })

  it('a negative value reads false', async () => {
    expect(await (label)(...([-1] as const))).toEqual('false')
  })

  it('a falsy value reads false', async () => {
    expect(await (label)(...([0] as const))).toEqual('false')
  })
})
