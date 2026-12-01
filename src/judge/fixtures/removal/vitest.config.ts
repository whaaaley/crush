import { judgeProject, questionsProject, recordProject } from '../../edges/plugin.ts'

export default {
  test: {
    projects: [judgeProject, questionsProject, recordProject].map((factory) => factory({ root: import.meta.dirname, include: ['*.check.ts'], entries: ['sign.ts'], steps: false })),
  },
}
