import { itemAt } from '../utils/ast.ts'
import { type Mutator, on, statement, text } from './mutator.ts'

// A swap for an `if` holding only another `if`, neither with an `else`, which runs its body as `&&` over both tests would: one `if` over both joined by `||`, so nesting a condition never drops the swap a written `&&` gets.
export const nestedCondition: Mutator = {
  name: 'NestedCondition',
  source: 'crush',
  parts: [
    on('IfStatement', (node, { source }) => {
      const { consequent } = node
      const only = consequent.type === 'BlockStatement' && consequent.body.length === 1 ? itemAt(consequent.body, 0) : consequent
      if (node.alternate || only.type !== 'IfStatement' || only.alternate) return []
      return [statement(node, `if ((${text(source, node.test)}) || (${text(source, only.test)})) ${text(source, only.consequent)}`)]
    }),
  ],
}
