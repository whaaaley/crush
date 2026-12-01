import { join } from 'node:path'
import { z } from 'zod'
import type { Ports } from '../views.ts'

const portsOutput = z.object({
  codePathWalker: z.custom<Ports['codePathWalker']>((value) => typeof value === 'function'),
  scopeWalker: z.custom<Ports['scopeWalker']>((value) => typeof value === 'function'),
  resolvedOf: z.custom<Ports['resolvedOf']>((value) => typeof value === 'function'),
})

// The ports from any crush `src` folder, as the main tree's while a worktree checks against it, so the import path is known only at run time.
export const portsIn = async (src: string): Promise<Ports> => {
  // oxlint-disable-next-line typescript/no-unsafe-assignment -- a module imported by a computed path carries no static type
  const [codePaths, scopes] = await Promise.all([import(join(src, 'graph/cfg/code-paths/analyzer.ts')), import(join(src, 'graph/cfg/scopes/scopes.ts'))])
  return portsOutput.parse({ ...codePaths, ...scopes })
}
