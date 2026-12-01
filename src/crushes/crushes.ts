import { callback } from './callback.crush.ts'
import type { Crush } from './crush.ts'
import { defaultValue } from './default-value.crush.ts'
import { dropOperand } from './drop-operand.crush.ts'
import { forceFork } from './force-fork.crush.ts'
import { loopOnce } from './loop-once.crush.ts'
import { optionalChain } from './optional-chain.crush.ts'
import { switchCase } from './switch-case.crush.ts'

// Every crush kind collapse iterates, each claiming the decision kinds it removes.
export const crushes: readonly Crush[] = [forceFork, loopOnce, dropOperand, switchCase, defaultValue, optionalChain, callback]
