import { z } from 'zod'

// A source can be any file the service is handed, so it is capped at what one record can hold rather than at a ladder step.
const sourceInput = z.string().max(1_048_576)

const offsetInput = z.number().int().nonnegative()

// One change a crush makes at the source's original offsets: the span it replaces and the text it leaves there.
const editInput = z.object({
  start: offsetInput,
  end: offsetInput,
  text: sourceInput,
})

// Lines a crush leaves too deep, as an unwrapped block's, and how many columns they move out.
const dedentInput = z.object({
  start: offsetInput,
  end: offsetInput,
  by: offsetInput,
})

// One fallen crush: the edits its removal makes and the lines it moves out.
const fallenInput = z.object({
  edits: z.array(editInput).min(1),
  dedents: z.array(dedentInput),
})

// A source, the path that says how it parses, and every crush that fell in it, which judging found no test fails without.
export const collapseInput = z.object({
  path: z.string().min(1).max(2048),
  source: sourceInput,
  fallen: z.array(fallenInput),
})

// The source with every fallen crush applied that could be, and by its place in the input each one applied, gone with a crush around it, refused for clashing with one, or backed off for leaving text that does not parse.
export const collapseOutput = z.object({
  source: sourceInput,
  applied: z.array(offsetInput),
  covered: z.array(offsetInput),
  clashed: z.array(offsetInput),
  broken: z.array(offsetInput),
})

export type Fallen = z.infer<typeof fallenInput>
export type CollapseInput = z.infer<typeof collapseInput>
export type CollapseOutput = z.infer<typeof collapseOutput>
