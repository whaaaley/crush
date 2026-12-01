import { type Mutator, inForkSide, on, replace } from './mutator.ts'

// A call throws instead, except inside a fork side, which force-fork already removes whole.
export const thrownCall: Mutator = {
  name: 'ThrownCall',
  source: 'cfg',
  parts: [on('CallExpression', (node, context) => (inForkSide(context) ? [] : [replace(context, node, "(() => { throw new Error('thrown by crush') })()")]))],
}
