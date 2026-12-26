import { resolve } from 'node:path'
import { defineConfig } from 'vite-plus'
import { judgeProject, questionsProject, recordProject, stressesProject } from './src/judge/edges/plugin.ts'
import { parityProvideKey, strykerParityProvideKey } from './src/parity/edges/vitest.ts'

const include = ['src/**/*.test.ts']
const integration = 'src/**/*.integration.test.ts'

// Vite+ and the project runner load these files by path.
const entries = ['src/judge/edges/{plugin,completion.reporter,hints.reporter}.ts', 'src/judge/{counters,runner,judge.test,report.test,stresses.test}.ts', 'src/parity/**/*.parity.ts', 'src/record/edges/parts.writer.ts']

const projects: object[] = [
  { test: { name: 'unit', include, exclude: ['**/node_modules/**', integration, 'src/judge/{judge,judge.shard-*,report,stresses,runner}.test.ts'] } },
  // The commands these tests start inherit NO_COLOR, since colour codes split the printed lines a test looks for, which macOS keeps even into a pipe.
  { test: { name: 'integration', include: [integration], exclude: ['**/node_modules/**'], env: { NO_COLOR: '1' } } },
]

// crush's own settings for its parity tasks, set here rather than in the environment: point a parity folder at a corpus to check it.
const settings = {
  parityFolder: 'src',
  parityPorts: 'src',
  strykerFolder: 'src',
  strykerPorts: 'src',
  strykerEvery: 'false',
}

// A folder is resolved from this config's own folder, since the parity files import the ports from theirs.
const paritySettings = { folder: resolve(import.meta.dirname, settings.parityFolder), ports: resolve(import.meta.dirname, settings.parityPorts) }
const strykerSettings = { folder: resolve(import.meta.dirname, settings.strykerFolder), ports: resolve(import.meta.dirname, settings.strykerPorts), every: settings.strykerEvery }

// The parity runs walk a whole corpus, so they join only under `--mode parity`.
// Each is handed its settings through Vitest, as the command projects hand their own, never through its workers' environment.
const parityProjects = [
  { test: { name: 'parity', include: ['src/parity/**/*.parity.ts'], exclude: ['src/parity/stryker/**'], provide: { [parityProvideKey]: paritySettings } } },
  { test: { name: 'parity:stryker', include: ['src/parity/stryker/*.parity.ts'], provide: { [strykerParityProvideKey]: strykerSettings } } },
]

const projectsOf = (mode: string): object[] => {
  const options = { root: import.meta.dirname, include, entries, jsx: false, exclude: [integration], steps: true }
  if (mode === 'record') return [recordProject(options)]
  if (mode === 'judge') return [judgeProject(options)]
  if (mode === 'redundant') return [judgeProject({ ...options, redundant: true })]
  if (mode === 'questions') return [questionsProject(options)]
  if (mode === 'stresses') return [stressesProject(options)]
  if (mode === 'parity') return [...projects, ...parityProjects]
  return projects
}

// A plain `vp test` runs the project's tests. The command's mode adds its Crush projects.
export default defineConfig(({ mode }) => ({
  fmt: {
    printWidth: 240,
    semi: false,
    singleQuote: true,
    ignorePatterns: ['migrations/**', 'src/judge/fixtures/planted/**', 'src/crush.tables.ts', 'src/graph/cfg/scopes/scopes.ts', 'package.json', 'SKILL.md', 'PLAN.md'],
  },
  lint: {
    plugins: ['typescript', 'unicorn', 'oxc'],
    categories: { perf: 'error' },
    options: { typeAware: true },
    rules: {
      curly: ['error', 'multi-line'],
      'typescript/explicit-function-return-type': 'error',
      'typescript/explicit-module-boundary-types': 'error',
      'typescript/no-explicit-any': 'error',
      'typescript/no-non-null-assertion': 'error',
      'typescript/no-unsafe-argument': 'error',
      'typescript/no-unsafe-assignment': 'error',
      'typescript/no-unsafe-call': 'error',
      'typescript/no-unsafe-member-access': 'error',
      'typescript/no-unsafe-return': 'error',
    },
    ignorePatterns: ['**/node_modules/**', 'migrations/**', 'src/judge/fixtures/planted/**'],
  },
  test: {
    // Files under an edges folder are left out, since the integration tests cover them.
    coverage: { provider: 'istanbul', include: ['src/**/*.ts'], exclude: ['src/**/edges/**', 'src/judge/fixtures/**', 'src/parity/**', '**/*.test.ts', '**/*.testing.ts'], reporter: ['text-summary', 'lcov'] },
    projects: projectsOf(mode),
  },
}))
