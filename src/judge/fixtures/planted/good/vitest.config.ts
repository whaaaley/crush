import { exploreProject, judgeProject, questionsProject, recordProject } from '../../../edges/plugin.ts'

const options = { root: import.meta.dirname, include: ['*.check.ts'], entries: [] }

export default ({ mode }: { mode: string }): { test: { projects: object[] } } => {
  if (mode === 'record') return { test: { projects: [recordProject(options)] } }
  if (mode === 'judge') return { test: { projects: [judgeProject(options)] } }
  if (mode === 'explore') return { test: { projects: [exploreProject(options)] } }
  if (mode === 'questions') return { test: { projects: [questionsProject(options)] } }
  return { test: { projects: [{ test: { name: 'unit', include: options.include } }] } }
}
