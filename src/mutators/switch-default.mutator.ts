import { type Mutator, on, statement, text } from './mutator.ts'

// A switch with no default gains one that throws, before its closing brace, so a case must check the path where no case matches.
export const switchDefault: Mutator = {
  name: 'SwitchDefault',
  source: 'cfg',
  parts: [
    on('SwitchStatement', (node, { source }) => {
      if (node.cases.some((option) => !option.test)) return []
      return [statement(node, `${text(source, node).slice(0, -1)}default: throw new Error('no case matched') }`)]
    }),
  ],
}
