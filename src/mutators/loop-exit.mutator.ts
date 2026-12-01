import { type Mutator, on, statement, text } from './mutator.ts'

const broken = on('BreakStatement', (node, { source }) => [statement(node, text(source, node).endsWith(';') ? 'return;' : 'return')])
const continued = on('ContinueStatement', (node, { source }) => [statement(node, text(source, node).replace('continue', 'break'))])

// mutmut's loop exit mutants: `break` leaves the whole function as `return`, and `continue` ends the loop as `break`, keeping its label.
export const loopExit: Mutator = { name: 'LoopExit', source: 'mutmut', parts: [broken, continued] }
