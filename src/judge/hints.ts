type HintCommand = 'record' | 'judge' | 'questions' | 'explore'

export type HintsInput = {
  command: HintCommand
  isPassed: boolean
  isRelated: boolean
  open: number
}

const skillLine = "skill: load the crush skill, or read the SKILL.md in crush's checkout, before acting on this output"

const hints: Record<HintCommand, string> = {
  record: 'hint: judge reuses every verdict whose basis still holds, so after an edit a related record and judge cost only what the edit reaches',
  judge: 'hint: questions lists each open question with its printed answers, and one answer near the top can settle questions farther down',
  questions: 'hint: answer with a test for behavior that must stay, with simpler code for behavior that can go, and with a justification only when no input can answer',
  explore: 'hint: each finding is a question, answered by a test that pins the input explore found',
}

const unedited = "edit a test's expected result to match a value the record shows"

type Steps = { next: string; dont: string[] }

// Where a run leaves the three-step loop of record, judge and questions, as the step to take next and the mistakes to avoid there.
const stepsOf = ({ command, isPassed, isRelated, open }: HintsInput): Steps => {
  const scope = isRelated ? ':related <paths>' : ''
  if (command === 'record' && !isPassed) return { next: `step 1 of 3, record: make each failing test printed above these lines pass, then run \`vp run record${scope}\` again`, dont: [unedited] }
  if (command === 'record') return { next: `step 2 of 3, judge: run \`vp run judge${scope}\``, dont: ['read questions before judging, since they come from the judged record'] }
  if (command === 'judge' && !isPassed) return { next: `step 2 of 3, judge: fix each failure printed above these lines, then run \`vp run judge${scope}\` again`, dont: [unedited] }
  if (command === 'judge') return { next: `step 3 of 3, questions: run \`vp run questions${scope}\` and answer each question from the top`, dont: ['answer from an earlier report, since judging may have settled or opened questions'] }
  if (command === 'explore') return { next: `step 3 of 3, questions: run \`vp run questions${scope}\` to read explore's findings with the other questions`, dont: ["gate a release on explore's findings, since explore is experimental"] }
  if (!isPassed && !open) return { next: `step 3 of 3, questions: fix each failure printed above these lines, then run \`vp run questions${scope}\` again`, dont: [unedited] }
  if (!open) return { next: 'done: 0 questions are open; run `vp run judge:redundant` to find tests another test already catches', dont: ['add a test no question asked for'] }

  return {
    next: `step 3 of 3, questions: answer the ${open} open questions from the top as their printed answers say, then run \`vp run record:related <paths>\`, \`vp run judge:related <paths>\` and \`vp run questions\` until it shows 0 open`,
    dont: [unedited, 'justify a question an input or simpler code can answer'],
  }
}

// The lines that end a command's output, with the next step last so an agent reading from the bottom sees it first.
export const hintLinesOf = (input: HintsInput): string[] => {
  const { next, dont } = stepsOf(input)

  return ['', hints[input.command], skillLine, ...dont.map((line) => `don't: ${line}`), `next: ${next}`]
}
