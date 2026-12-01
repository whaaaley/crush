import { join } from 'node:path'
import { z } from 'zod'
import type { bindingsOf } from '../../../graph/cfg/cfg.ts'
import type { pathsOf } from '../../../graph/cfg/paths.ts'
import type { Mutator } from '../../../mutators/mutator.ts'
import type { parse, walk } from '../../../utils/ast.ts'

// What the check runs of crush: its StrykerJS ports, the parse and walk they read, and the code paths a string port's bindings come from.
export type Ports = { mutators: readonly Mutator[]; parse: typeof parse; walk: typeof walk; pathsOf: typeof pathsOf; bindingsOf: typeof bindingsOf }

const isFunction = (value: unknown): boolean => typeof value === 'function'

const mutatorOutput = z.custom<Mutator>(
  (value) => typeof value === 'object' && value !== null && 'name' in value && typeof value.name === 'string' && 'source' in value && typeof value.source === 'string' && 'parts' in value && Array.isArray(value.parts),
)

const portsOutput = z.object({
  mutators: z.array(mutatorOutput),
  parse: z.custom<Ports['parse']>(isFunction),
  walk: z.custom<Ports['walk']>(isFunction),
  pathsOf: z.custom<Ports['pathsOf']>(isFunction),
  bindingsOf: z.custom<Ports['bindingsOf']>(isFunction),
})

// The ports from any crush `src` folder, as the main tree's while a worktree checks against it, so the import path is known only at run time.
// Only the wired StrykerJS ports run, since LogicalOperator and OptionalChaining are archived for the crushes that cover them.
export const portsIn = async (src: string): Promise<Ports> => {
  const modules = ['mutators/mutators.ts', 'utils/ast.ts', 'graph/cfg/paths.ts', 'graph/cfg/cfg.ts']
  const loaded = await Promise.all(modules.map((module) => import(join(src, module))))
  // oxlint-disable-next-line typescript/no-unsafe-argument -- a module imported by a computed path carries no static type
  const { mutators, ...rest } = portsOutput.parse(Object.assign({}, ...loaded))
  return { ...rest, mutators: mutators.filter((mutator) => mutator.source === 'stryker') }
}
