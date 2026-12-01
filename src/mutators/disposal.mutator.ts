import { type Mutator, on } from './mutator.ts'

// A `using` declaration becomes `const`, so a case must observe the resource's disposal, except one heading a for...of.
export const disposal: Mutator = {
  name: 'Disposal',
  source: 'cfg',
  parts: [
    on('VariableDeclaration', (node, { parent, source }) => {
      if ((node.kind !== 'using' && node.kind !== 'await using') || parent.type === 'ForOfStatement') return []
      return [{ start: node.start, end: node.end, replacement: `const${source.slice(node.start + node.kind.length, node.end)}`, kind: 'disposal' }]
    }),
  ],
}
