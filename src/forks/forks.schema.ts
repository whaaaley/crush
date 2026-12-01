import { z } from 'zod'

// One fork plugin, as a project passes it to the command project: the export whose calls it removes, the count of arguments those calls pass, and each text a removal leaves in place of a call.
// A helper called in two forms, as data first and data last, gets one plugin per count, so a removal never reads one form's arguments as the other's.
// A removal names the call's arguments as `$0`, `$1` and so on, and a method call's receiver as `$this`.
export const forkPluginInput = z.object({
  name: z.string().min(1).max(64),
  export: z.object({
    module: z.string().min(1).max(512),
    name: z.string().min(1).max(256),
  }),
  arity: z.number().int().nonnegative().max(64),
  removals: z.array(z.string().min(1).max(2048)).min(1),
})

export const forkPluginsInput = z.array(forkPluginInput)

export type ForkPlugin = z.infer<typeof forkPluginInput>
