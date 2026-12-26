import { z } from 'zod'

export const questionKinds = ['crush', 'reach', 'call', 'side', 'tell', 'matter', 'behavior', 'test', 'unused', 'unexport', 'untested', 'testonly', 'steps', 'answers', 'finding', 'no-split'] as const

// Matches a question id with pipes and percent signs escaped inside its fields.
// `same-result` is asked no more, and still matches so that a justification of one is reported for removal rather than refused.
export const questionIdPattern = /^(crush|reach|call|side|tell|matter|behavior|test|unused|unexport|untested|testonly|steps|answers|finding|same-result|no-split)\|(?:[^|%]|%25|%7C)+\|(?:[^|%]|%25|%7C)*\|\d+\|(?:[^|%]|%25|%7C)+$/

const questionIdLength = 2048
export const encodedQuestionIdLength = questionIdLength * 3

// A question id names its kind, file, function and code, never a line, so edits around the code leave it as it was.
export const questionId = z
  .string()
  .max(encodedQuestionIdLength)
  .regex(questionIdPattern)
  .refine((id) => id.replaceAll('%25', ' ').replaceAll('%7C', ' ').length <= questionIdLength, 'Too big: question id exceeds its unescaped length limit')

// One open item a question asks about: the code it is about, the function holding it, for a tell question the code that replaces it, and for a side question the side no test takes, empty for any other.
// A source path or function name is bounded as a path and a name; the code is capped at a short span's length.
export const questionInput = z.object({
  kind: z.enum(questionKinds),
  file: z.string().min(1).max(512),
  function: z.string().max(256),
  code: z.string().min(1).max(1024),
  replacement: z.string().max(1024),
})

// A question as the agent reads it: its id, kind, ask and the answers it takes.
const questionOutput = z.object({
  id: questionId,
  kind: z.enum(questionKinds),
  ask: z.string(),
  answers: z.array(z.string()),
})

export type QuestionInput = z.infer<typeof questionInput>
export type QuestionOutput = z.infer<typeof questionOutput>
