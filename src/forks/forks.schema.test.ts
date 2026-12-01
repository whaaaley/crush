import { describe, expect, it } from 'vite-plus/test'
import { forkPluginInput } from './forks.schema.ts'

describe('forkPluginInput', () => {
  it('takes a plugin with a removal and refuses one with none or a negative count of arguments', { meta: { steps: 0 } }, () => {
    const plugin = { name: 'tap', export: { module: 'lib', name: 'tap' }, arity: 2, removals: ['$1'] }
    expect([forkPluginInput.safeParse(plugin).success, forkPluginInput.safeParse({ ...plugin, removals: [] }).success, forkPluginInput.safeParse({ ...plugin, arity: -1 }).success]).toEqual([true, false, false])
  })
})
