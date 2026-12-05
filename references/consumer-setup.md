# Consumer setup

Install `vite-plus` in the consumer so the plugin can resolve `vite-plus/test` from the consumer's root.
This `vite.config.ts` assumes crush as a submodule at `vendor/crush`, its dependencies installed and linked as the README's Install shows, so it imports by the package name `crush`.
Set `include` to the consumer's test files and `entries` to its production entry files.
Pass `steps: false` to disable step questions.

```ts
import { defineConfig } from 'vite-plus'
import { judgeProject, questionsProject, recordProject, stressesProject } from 'crush'

const include = ['src/**/*.test.ts']
const entries = ['src/index.ts']
const options = { root: import.meta.dirname, include, entries }
const projectsOf = (mode: string): object[] => {
  if (mode === 'record') return [recordProject(options)]
  if (mode === 'judge') return [judgeProject(options)]
  if (mode === 'redundant') return [judgeProject({ ...options, redundant: true })]
  if (mode === 'questions') return [questionsProject(options)]
  if (mode === 'stresses') return [stressesProject(options)]
  return [{ test: { name: 'unit', include } }]
}

export default defineConfig(({ mode }) => ({
  test: {
    projects: projectsOf(mode),
  },
}))
```

The `scripts` entries in `package.json` for that config are:

```json
{
  "record": "vp test --run --mode record --project record --reporter crush/reporter",
  "record:related": "vp test related --run --mode record --project record --reporter crush/reporter",
  "judge": "vp test --run --mode judge --project judge --reporter crush/reporter",
  "judge:related": "vp test related --run --mode judge --project judge --reporter crush/reporter",
  "judge:redundant": "vp test --run --mode redundant --project judge --reporter crush/reporter",
  "questions": "vp test --run --mode questions --project questions --reporter default --reporter crush/hints",
  "questions:related": "vp test related --run --mode questions --project questions --reporter default --reporter crush/hints",
  "stresses": "vp test --run --mode stresses --project stresses"
}
```

Install `typescript` and `@types/node` in the consumer for type checking.
Merge this `tsconfig.json` into the consumer's configuration to check the Vite config, tests and the submodule's metadata augmentation together.
Crush uses `Temporal`, whose types require `lib: ["esnext"]` with the TypeScript version used by crush.
The plugin source needs the submodule's `ProvidedContext` augmentation, and tests use the `meta` fields crush reads.

```json
{
  "compilerOptions": {
    "target": "es2024",
    "lib": ["esnext"],
    "types": ["node"],
    "module": "esnext",
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true
  },
  "include": ["vite.config.ts", "src"]
}
```

Add a declaration file under `src` that extends the consumer's own `TaskMeta` with crush's fields.
An augmentation reaches the module as resolved from the file declaring it, so the submodule's own reaches only its own `vite-plus` install, never the consumer's.

```ts
import type { CrushTaskMeta } from '../vendor/crush/src/judge/task-meta.d.ts'

declare module 'vite-plus/test' {
  interface TaskMeta extends CrushTaskMeta {}
}
```

The submodule's declaration gives `steps` a numeric type, `answers` a string or a list of strings, and `keeps` and `stepsReason` string types.
Revisions that support explore also declare `explores` as a string.

## Justifications

Put an array of `{ id, basis, reason }` entries in `meta.justifies` on the function's `describe` in its test file; there are no `<name>.justify.ts` files.
Copy the `id` the report prints, set `basis` to `refresh` and explain why the code must stay in `reason`; the next `vp run questions` writes the current basis in its place.
The report asks again, apart from new questions, when the basis changes.
`CrushTaskMeta` declares `justifies?: Justification[]`.

## Question ids

A question id's fields are percent-encoded, so a `|` inside a field is written `%7C` and a `%` is written `%25`.
An id copied before that encoding, with a raw `|` inside a field, no longer matches and must be rewritten.
