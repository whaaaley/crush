import { type Mutator, on, statement, text } from './mutator.ts'

// Matches the for await prefix at the beginning of a loop.
export const forAwaitPattern = /^for\s+await\b/

// A `for await` loop made plain, so a test must notice its items no longer being awaited, which no crush removes since loop-once is refused by any test running two items.
export const syncIteration: Mutator = {
  name: 'SyncIteration',
  source: 'cfg',
  parts: [on('ForOfStatement', (node, { source }) => (node.await ? [statement(node, text(source, node).replace(forAwaitPattern, 'for'))] : []))],
}
