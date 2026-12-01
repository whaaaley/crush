// The first answer work gives that is not null, each item's work starting only once the one before it ends, since such work shares state no two runs may touch at once.
export const firstInOrder = async <Item, Answer>(items: Iterable<Item>, work: (item: Item) => Promise<Answer | null>): Promise<Answer | null> => {
  for (const item of items) {
    // oxlint-disable-next-line no-await-in-loop -- each item's work must end before the next starts, and an answer stops the rest
    const answer = await work(item)
    if (answer !== null) return answer
  }

  return null
}

// Runs each item's work once the one before it ends, as firstInOrder does with work that never answers.
export const eachInOrder = async <Item>(items: Iterable<Item>, work: (item: Item) => Promise<void>): Promise<void> => {
  await firstInOrder(items, async (item) => {
    await work(item)
    return null
  })
}
