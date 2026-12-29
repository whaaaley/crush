# crush

[![Release](https://github.com/whaaaley/crush/actions/workflows/release.yaml/badge.svg)](https://github.com/whaaaley/crush/actions/workflows/release.yaml)
[![npm](https://img.shields.io/npm/v/@whaaaley/crush?label=npm%20package)](https://www.npmjs.com/package/@whaaaley/crush)
[![JSR](https://jsr.io/badges/@whaaaley/crush)](https://jsr.io/@whaaaley/crush)
[![License: MIT](https://img.shields.io/badge/MIT-blue)](LICENSE)

**Shows which parts of your TypeScript code no test would miss.**

Crush is a mutation testing tool for TypeScript projects that test with Vitest.
It changes your code one place at a time, removing a branch or changing a value, and runs your tests against each change.
A change that no test notices becomes a question, and you or an agent answer it with a new test, simpler code, or a written justification.
Each question has an id that stays the same across unrelated edits, so an answer names the question it belongs to, however the code around it moves.

Crush runs as a Vite plugin and a set of Vitest projects in your own `vite.config.ts`, so its commands are ordinary `vp test` runs of your own tests; [Install](#install) has the setup and [Usage](#usage) the commands, with what each of them prints.
Separate docs cover [the entries a project declares](docs/entries.md), [the stresses a report counts](docs/stresses.md) and [parity with ESLint and StrykerJS](docs/parity.md), and [SKILL.md](SKILL.md) covers answering a report.

## Quick start

You need Node 26 or newer and git; the rest comes with the install.
This starts from an empty folder and ends at crush's first question.

1. Make a project:

   ```sh
   mkdir crush-quick-start
   cd crush-quick-start
   git init
   mkdir src
   ```

2. Save this as `package.json`:

   ```json
   {
     "type": "module",
     "scripts": {
       "record": "vp test --run --mode record --project record --reporter @whaaaley/crush/reporter",
       "judge": "vp test --run --mode judge --project judge --reporter @whaaaley/crush/reporter",
       "questions": "vp test --run --mode questions --project questions --reporter default --reporter @whaaaley/crush/hints"
     }
   }
   ```

3. Install crush, with the Vite+ it runs on:

   ```sh
   npm install --save-dev vite-plus @whaaaley/crush
   ```

4. Save this as `vite.config.ts`:

   ```ts
   import { judgeProject, questionsProject, recordProject } from '@whaaaley/crush'
   import { defineConfig } from 'vite-plus'

   const include = ['src/**/*.test.ts']
   const options = { root: import.meta.dirname, include, entries: ['src/index.ts'], steps: false }

   export default defineConfig(({ mode }) => {
     if (mode === 'record') return { test: { projects: [recordProject(options)] } }
     if (mode === 'judge') return { test: { projects: [judgeProject(options)] } }
     if (mode === 'questions') return { test: { projects: [questionsProject(options)] } }
     return { test: { include } }
   })
   ```

5. Save this function as `src/index.ts`:

   ```ts
   export const shipping = (total: number): number => {
     if (total >= 50) return 0
     return 5
   }
   ```

6. Save its test, which never tries a large order, as `src/index.test.ts`:

   ```ts
   import { expect, test } from 'vite-plus/test'
   import { shipping } from './index.ts'

   test('charges for a small order', () => {
     expect(shipping(20)).toBe(5)
   })
   ```

7. Run crush:

   ```sh
   npx vp run record
   npx vp run judge
   npx vp run questions
   ```

The last command fails, since questions are open, and among its output are these two, each also with a `basis:` line left out here:

```
↳ 1. src/index.ts:2  Can any input tell `50` from `(51)` in `shipping`?
id: tell|src/index.ts|shipping|0|50
yes: add that input
no: use `(51)`
↳ 2. src/index.ts:2  Can any input make `total >= 50` true in `shipping`?
id: side|src/index.ts|shipping|1|total >= 50
yes: add that input
no: remove what runs when it is true
```

An order of exactly 50 answers both, so add this test to the end of `src/index.test.ts`:

```ts
test('ships an order of 50 for free', () => {
  expect(shipping(50)).toBe(0)
})
```

Run the three commands of step 7 again, and no question is open.
Where crush's own output names a command such as `vp run judge`, put `npx` before it unless Vite+ is installed globally.

## Background

Crush runs on Node and Vitest through Vite+.
It parses code with oxc, and its record is in SQLite.

A run goes through these stages, each in its own folder under `src/`:

- **Graphs:** it builds each file's control-flow graph from ESLint's code paths over oxc's syntax tree, and one dependency graph of the whole project's files, exports, bindings and functions, joined by the loads, reads and calls between them.
- **Decisions:** it finds every place the code can go more than one way, by the kinds in `src/decisions/`.
- **Changes:** it removes one side of a decision at a time with the crushes in `src/crushes/`, and changes one value at a time with the mutators in `src/mutators/`.
- **Collapse:** it combines the removals that judging verified and that fit together into the simpler source the report shows, with `src/collapse/`.
- **Questions:** it asks one question per open item in `src/questions/`, each named by an id made of its kind, file, function and code rather than a line number.
- **Record:** it keeps what only a run can know in `.crush/record.db`, whose tables `src/crush.tables.ts` defines; a record in an older or newer record format is deleted and rebuilt, since a run can fill it again.

## Install

You need Node 26 or newer, Vite+ (`vp`), and a project under git whose tests run in Vitest.

Install crush from npm or JSR as a dev dependency:

```sh
npm install --save-dev @whaaaley/crush
jsr add --dev @whaaaley/crush
```

Crush lists `vite-plus` as a peer dependency, so it uses your project's own copy, and both share one Vitest.

Then set it up in two files, as [references/consumer-setup.md](references/consumer-setup.md) shows in full:

1. In `vite.config.ts`, import crush's projects from `@whaaaley/crush` and add them to your test projects.
2. In `package.json`, add crush's tasks, copying each one's reporter settings from the reference, since record and judge report through `@whaaaley/crush/reporter`, questions through `@whaaaley/crush/hints`, and stresses through Vitest's own reporter.

## Usage

Run each command from the root of the project crush is set up in, and let one finish before starting the next.
A normal pass is `vp run record`, then `vp run judge`, then `vp run questions`.

- `vp run record`: Runs your tests once and saves what they do as the baseline.
- `vp run record:related <paths>`: Records only the test files those paths reach, and keeps the rest.
- `vp run judge`: Tries each change against the baseline and stops at the first test that catches it.
- `vp run judge:related <paths>`: Judges only the places those paths reach.
- `vp run judge:redundant`: Judges as `judge` does, then reruns the other tests for each catch to find a second test that catches it, so a test another one already covers is asked about.
- `vp run questions`: Lists the open questions.
- `vp run questions:related <paths>`: Lists only the questions for the sources those paths reach.
- `vp run stresses`: Prints how many tests each mutator and the crushes exercise.

A question that asks whether code can go stands for everything that would go with it, so crush asks nothing more about the code inside while that question is open.
Once a test or a justification shows that the code has to stay, the questions inside it are asked.
A justification written for one of them stands in the meantime.

### Justifying a question

Some questions have no test that can answer them, because no input your code accepts tells the two versions apart.
Answer one of those with a justification on the `describe` of that function's tests, written inline as `meta: { justifies: [{ id, basis, reason }] }`:

1. Add an entry with the question's id, the basis `refresh`, and a reason saying why no input can answer it.
2. Run `vp run questions`, which replaces `refresh` with the current basis and accepts the entry.

A justification stays accepted while its position, the source it covers and the code its verdicts read stay the same, and crush never collapses a removal that has one.
When that code changes, the justification is reported apart from new questions, and setting its basis back to `refresh` accepts it again.

### A worked example

This `clamp` takes a range whose callers keep `min <= max`, with one test below the range and one in it:

```ts
export const clamp = (value: bigint, min: bigint, max: bigint): bigint => {
  if (value < min) return min
  if (value > max) return max
  return value
}
```

After `vp run record` and `vp run judge`, `vp run questions` asks two questions about `src/clamp.ts` and one about each test's steps, each with the answers that settle it, shown here for the file and the first test:

```
↳ 1. src/clamp.ts:2  Can any input tell `value < min` from `(value <= min)` in `clamp`?
id: tell|src/clamp.ts|clamp|0|value < min
yes: add that input
no: use `(value <= min)`
↳ 2. src/clamp.ts:3  Can any input make `value > max` true in `clamp`?
id: side|src/clamp.ts|clamp|1|value > max
yes: add that input
no: remove what runs when it is true
↳ 1. `raises a value below the range to its minimum` took 1 steps and its test states no count. Is that the work it needs?
yes: write `steps: 1` in the test's meta, then record again
no: make the code `raises a value below the range to its minimum` runs do less work
```

Each takes a different answer:

- **A test:** no test passes a value above the range, so question 2 is answered by one that does, `expect(clamp(15n, 0n, 10n)).toBe(10n)`.
- **Steps:** each test states the work it takes as `meta: { steps: 1 }`, so crush asks about a slower one.
- **A justification:** at `value` equal to `min` both `<` and `<=` return `min`, and a `bigint` has no `-0` to tell them apart as a `number` would, so no input in the contract `min <= max` can answer question 1, and the same holds for `>` against `>=` at `max`, which judging asks once the test above reaches it. Each goes on the `describe` as written under Usage:

```ts
describe('clamp', {
  meta: {
    justifies: [
      { id: 'tell|src/clamp.ts|clamp|0|value < min', basis: 'refresh', reason: 'Callers keep min <= max, and at value equal to min both sides return min with no -0 in a bigint, so no such input tells < from <=.' },
      { id: 'tell|src/clamp.ts|clamp|0|value > max', basis: 'refresh', reason: 'At value equal to max both sides return max, and a bigint has no -0, so no input tells > from >=.' },
    ],
  },
}, () => {
```

A fresh record, judge and questions then prints that no question is open, and `vp run questions` has written each justification's basis in place of `refresh`.
Simpler code is the fourth answer: had both sides behaved the same for every input that matters, as `no:` offers, the code would change to the one the question names.

### What a command prints last

Record, judge and questions end with a blank line, then a `hint:` line, a `skill:` line, one or more `don't:` lines and a `next:` line, which names one command to run as printed.
Stresses prints none, since its output is the work.
A related run names the related task, as `judge:related <paths>` after `record:related <paths>`.

What `next:` names, after each command:

- **Record, a test failed**: fixing each failing test, then `vp run record` again
- **Record, passed**: `vp run judge`
- **Judge, a test failed**: fixing each failure, then `vp run judge` again
- **Judge, passed**: `vp run questions`
- **Questions, some open**: answering the first one in its file, then `vp run record:related <file>`, `vp run judge:related <file>` and, once that has run, `vp run questions`
- **Questions, open, no file**: answering them from the top, then `vp run record`, `judge` and `questions`
- **Questions, none open, failed**: fixing each failure printed, then `vp run questions` again
- **Questions, none open, passed**: done, and `vp run judge:redundant`

The questions hint names asking the user, with the question's id and both readings, when the code's intent is unknown, and a `don't:` line says to note such a question for the user and go on.

### Plugins

Judging checks whether your tests notice a change to your code: a mutant no test catches, or a branch no test needs, becomes a question.
It can't find a bug the code and its tests agree on, as an input no test passes that the code gets wrong.
A plugin such as crush-fuzz looks for those through `@whaaaley/crush/api`, and each finding it saves becomes a question that names the plugin.
A plugin declares `@whaaaley/crush` as a peer on the crush minor it was built against, so a crush minor that changes the API refuses the install.

## Why

A mutation score counts how many changes your tests missed, but it does not say what to do about each one.
Crush turns each missed change into a question with one of three answers: a test that catches it, simpler code that removes it, or a justification saying why no input can.
Each question keeps its id across unrelated edits, so an answer stays attached to its question, and it holds until its code changes.

Crush removes whole branches as well as changing values, so it finds code no test needs, not only values no test checks.
It runs inside Vitest as ordinary `vp test` runs of your own tests, so judging uses the same setup, aliases and plugins your tests do.

## Tested on

Crush is built and tested on the Node version in `.node-version` and the Vite+ version in `package.json`, with the Vitest that Vite+ brings along, never another one.

Its ports of ESLint's code paths and StrykerJS's mutators are checked against those tools on these projects:

- ESLint v10.15.0, Vite v8.3.8, TypeScript v5.6.3, Babel v7.25.7, Acorn 8.12.1, Prettier 3.3.3, Vue v3.5.45
- hono v4.13.19, Svelte 5.58.0, date-fns v4.4.0, zod v4.6.7, TanStack Query core 5.108.1 and Astro 7.4.13
- redux-saga 1.3.0, NestJS v10.4.4, TypeORM 0.3.20, RxJS 7.8.1, type-fest v4.26.1 and Preact 10.24.2
- Excalidraw v0.17.0
- three.js r168, Jest v29.7.0, Vitest v5.1.1, babel-plugin-jsx v3.0.0, Deno v2.9.8, swc v1.16.22, cva v0.7.1 and Tailwind CSS v4.3.3

[Speed](#speed) times record and judge on hono from this list and on crush itself.

## Speed

<img src="https://raw.githubusercontent.com/whaaaley/crush-bench/e169111/results.svg" width="100%" alt="Whole run per project, crush compared with StrykerJS">

The chart compares one whole run of crush with one of StrykerJS 10.1.1 on two projects: hono, and crush itself.
[crush-bench](https://github.com/whaaaley/crush-bench) measured it, and its README says how each project is set up.

- **Crush's run** is a record followed by a judge.
- **StrykerJS's run** is `stryker run` with its Vitest runner and per-test coverage.
- **Each figure** is the fastest of three runs, each a new process timed by [hyperfine](https://github.com/sharkdp/hyperfine).
- **The chart** names the date, crush's version and the machine's processor.

The two tools try different changes, since crush removes branches as well as changing values, so the chart compares whole runs, not the cost of each change.

## Known limits

In these cases crush can judge code wrongly, or not judge it at all:

- **Module state between reruns:** rerunning a test against a change can leave module state behind that a later test reads, so a later change can survive where a fresh load of the module would have caught it.
- **Tests that leak globals:** crush runs test files without isolation, so files that share a worker share its globals, and a test that sets a global and never restores it can change the verdicts of later files in that worker; hono's `global.fetch` mock is one example.
- **Unsteady tests:** a test that does different work on different runs, such as one that branches on `Math.random`, can get different verdicts from one judge to the next; crush marks it and asks.
- **Generators:** crush captures an exported generator expression by its arguments only, because its body runs later as the caller iterates, so a plugin can seed inputs from its calls but the path checks never see its body; an exported generator declaration is not captured at all.
- **Async exports:** crush attaches a handler when it reads an async export's result, so a rejection the test leaves unhandled is not reported in crush's baseline; your own `vp test` still reports it.
- **Conversions no test needs:** crush asks nothing about a `String(...)` or `Number(...)` call that gave back its argument unchanged in every call your tests made, since most serve the type checker alone; so it also stays silent where your tests never pass the value that needs converting.
- **Tests that count justifications:** a verdict is judged again when a justification its tests read changes; crush misses a test that takes the list while its file loads, without naming `meta` or `justifies` in its own code, and then reads only how many entries it holds or finds the one it looks for missing.
- **ES modules only:** crush reads every file except a `.cjs` file as an ES module, as ESLint does, and does not support CommonJS.

## Project structure

```
src/              the engine, one folder per stage
migrations/main/  the record database's migrations, which Drizzle generates
docs/             the docs this README links
references/       the setup reference SKILL.md points to
scripts/
  check           the format, lint and test checks
  ci/             the release scripts the workflows run
  github/         the script that sets the secrets
vite.config.ts    crush's own lint, format and test settings, and the Vitest projects
```

The stages are `decisions/`, `crushes/`, `mutators/`, `graph/`, `collapse/`, `capture/`, `instrument/`, `record/`, `judge/`, `questions/`, `justify/`, `forks/`, `stresses/` and `parity/`.
Shared helpers are in `src/utils/`, and the record's tables in `src/crush.tables.ts`, from which the migrations are generated.

## Testing instructions

Run each command from the repository's root:

```sh
scripts/check lint         # the last four below, together
scripts/check test         # the unit tests
scripts/check cov          # the unit tests with a coverage report
scripts/check integration  # the integration tests
vp run test:unit           # the unit tests
vp run test:integration    # crush end to end on sample projects, which takes longer
vp run typecheck           # the types, with tsc
vp run lint                # lint, failing on any warning
vp run fmt                 # the formatting, changing no file
vp run konsistent          # the file layout konsistent.json declares
```

## Code style

Where the shared rules name a placeholder, this repository's value is:

- `<product>.tables.ts` is `src/crush.tables.ts`.

Load the skill for each kind of change:

- `crush` for reading a report or answering its questions.
- `konsistent` for `konsistent.json`.
- `test` for a suite.
- `write-skill` for `SKILL.md`.
- `write-docs` for this README or the docs.

Keep crush's lint, format and test settings in `vite.config.ts`, adding no separate config file for them.
A second config file would split those settings between two places that can disagree.

## Pins

These packages are held at one exact version in `package.json`, instead of a range:

- **`drizzle-orm` and `drizzle-kit`** are held at a 1.0 release candidate. Drizzle's driver for Node's built-in `node:sqlite` exists only in the 1.0 line, and a prerelease can change anything from one candidate to the next. Both move together to 1.0 once it is released.
- **`eslint` and `eslint-scope`** are dev dependencies that crush's code-path and scope ports in `src/graph/cfg/` follow line by line, and `vp run parity:eslint` checks crush against them. Each of the two moves only together with the port that follows it.
- **`@vitest/coverage-istanbul`** is held at the exact release of the Vitest that Vite+ runs, since it refuses to start beside any other. It moves together with `vite-plus`.
- **`@stryker-mutator/instrumenter`** is a dev dependency that `vp run parity:stryker` compares crush's mutators against. A new release can change its mutators, so moving it means rerunning that check and sorting out each new difference.

## Unsupported

Features that were proposed and declined stand here, with the reason. There are none so far.

## Contributing

1. Clone crush, then run `vp install` and `vp run install-hooks` at its root.
2. Before each commit, run the checks in [Testing instructions](#testing-instructions).
3. Write each commit message as a [Conventional Commits](https://www.conventionalcommits.org/) subject, such as `fix: ...` or `feat: ...`; the commit hook checks it with [motto](https://github.com/whaaaley/motto), which lets only git's own subjects pass, such as a revert.

A pull request runs `.github/workflows/check.yaml`.
Each push to `main` runs `.github/workflows/release.yaml`, which runs the same checks.
Once they pass, [cadence](https://github.com/whaaaley/cadence) reads the next version from the commits, tags it and makes the GitHub release, and that version is then published to npm and JSR.
The version in `package.json` and `jsr.json` is a placeholder that CI replaces.

## License

Crush is released under the [MIT license](LICENSE), copyright 2026 Dustin Dowell.

Parts of its code and tests are translated from these projects, each under its own license:

- [ESLint](https://github.com/eslint/eslint) copyright OpenJS Foundation and other contributors (MIT): code-path analysis and its tests
- [eslint-scope](https://github.com/eslint/js/tree/main/packages/eslint-scope) copyright JS Foundation and other contributors (BSD-2-Clause): the scope referencer and the tests that come with it, both ported
- [StrykerJS](https://github.com/stryker-mutator/stryker-js) copyright Nico Jansen, Simon de Lang and the StrykerJS contributors (Apache-2.0): mutators

Each project's full notice and license is in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
