# crush

[![Release](https://github.com/whaaaley/crush/actions/workflows/release.yaml/badge.svg)](https://github.com/whaaaley/crush/actions/workflows/release.yaml)
[![npm](https://img.shields.io/npm/v/@whaaaley/crush)](https://www.npmjs.com/package/@whaaaley/crush)
[![JSR](https://jsr.io/badges/@whaaaley/crush)](https://jsr.io/@whaaaley/crush)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

crush is a mutation engine for TypeScript, built for agent loops: every piece of code stands only while a test holds it up, and every doubtful piece becomes a question an agent answers with a test, simpler code or a justification.
It's a Vite plugin with Vitest projects: you add its projects to your `vite.config.ts`, its plugin instruments your sources as Vite transforms them, and its commands are plain `vp test` runs of your own tests.
In crush's own repository, `package.json` defines the tasks and `vite.config.ts` the lint, format and test settings and the Vitest projects each command runs.
Separate docs cover [the entries a project declares](docs/entries.md), [the stresses a report counts](docs/stresses.md), and [parity with ESLint and StrykerJS](docs/parity.md), and [SKILL.md](SKILL.md) covers answering a report.

## Background

It runs on Node and Vitest through Vite+, parsing with oxc and keeping its record in SQLite through Drizzle.

- It builds each file's control-flow graph from ESLint's code paths over oxc's tree, and a dependency graph of the whole project's files, exports, bindings and functions, joined by the loads, reads and calls between them.
- It finds every place the code can go more than one way, from the decision kinds in `src/decisions/`.
- It removes one side of a decision at a time with the crushes in `src/crushes/`, and changes one value at a time with the mutators in `src/mutators/`.
- It collapses the graph with `src/collapse/`, where a crush site stands only while some case runs its side and fails without it.
- It asks one question per open item, each named by a stable id that holds its kind, file, function and code, never a line, built in `src/questions/`.
- It keeps what only a run can know in `.crush/record.db`, whose tables `src/crush.tables.ts` defines, and deletes and rebuilds a record of another version, since every row can be recorded again.

## Install

You need Node, Vite+ (`vp`) and a project under git, whose tests run in Vitest.

```sh
npm install --save-dev @whaaaley/crush
jsr add --dev @whaaaley/crush
```

crush uses your project's own `vite-plus`, which it names as a peer dependency, so its tests and yours register with one Vitest.
Add crush's projects to your `vite.config.ts`, importing them from `@whaaaley/crush`, and its tasks to your `package.json`, with `--reporter @whaaaley/crush/reporter`, as [references/consumer-setup.md](references/consumer-setup.md) shows.

## Usage

Run each from the root of the project crush is set up in, waiting for one to finish before the next.

- `vp run record` saves the baseline.
- `vp run record:related <paths>` records only the test files those paths reach, keeping the rest of the record.
- `vp run judge` judges the mutations and verifies the removals, stopping at each mutation's first catching test.
- `vp run judge:related <paths>` judges only the sites those paths reach.
- `vp run judge:redundant` judges as `vp run judge` does, then reruns the other tests of each catch to find a second catcher, which is what shows a test redundant and asks whether it can go.
- `vp run questions` lists the open questions.
- `vp run questions:related <paths>` lists only the questions of the sources those paths reach.
- `vp run explore` searches a property for inputs that break it, seeded from the record. Explore is experimental in 0.1: its findings can change between releases, and it may move to a plugin of its own.
- `vp run explore:related <paths>` searches only the exports those paths reach.
- `vp run stresses` prints how many tests each mutator and the crushes drive.

A question no test can answer takes an inline literal `meta: { justifies: [{ id, basis, reason }] }` on the function's `describe` in its test file:

1. Put the reported id in the final array slot with the basis `refresh`, and write why no input can answer the question.
2. Run `vp run questions`, which writes the current basis in place of `refresh` and accepts the entry.

A justification whose code moves is reported apart from new questions; setting its basis to `refresh` again accepts it once its reason still holds.

The answer stands while its position, source and the code read by its verdicts stay the same, and a justified crush is never collapsed.

### A worked example

This `clamp` takes a range whose callers keep `min <= max`, and has one test below the range and one inside it:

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
- **Steps:** each test states the work it takes as `meta: { steps: 1 }`, so a later change that makes it slower is asked about.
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
Simpler code is the fourth answer: had both sides of a question behaved the same for every input that matters, as `no:` offers, the code would change to the one the question names instead.

### What each command prints last

Record, judge, questions and explore end with a blank line, then a `hint:` line, a `skill:` line, one or more `don't:` lines and a `next:` line, which names one command to run as printed.
Stresses prints none, since its output is the work.
A related run names the related task, as `vp run judge:related <paths>` after `vp run record:related <paths>`.

| Command and state            | `next:` names                                                                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| record, a test failed        | fixing each failing test, then `vp run record` again                                                                                      |
| record, passed               | `vp run judge`                                                                                                                            |
| judge, a test failed         | fixing each failure, then `vp run judge` again                                                                                            |
| judge, passed                | `vp run questions`                                                                                                                        |
| explore                      | `vp run questions`                                                                                                                        |
| questions, some open         | answering the first open question, in its file, then `vp run record:related <file>`, `vp run judge:related <file>` and `vp run questions` |
| questions, open, no file     | answering them from the top, then `vp run record`, `vp run judge` and `vp run questions`                                                  |
| questions, none open, failed | fixing each failure printed, then `vp run questions` again                                                                                |
| questions, none open, passed | done, and `vp run judge:redundant`                                                                                                        |

The questions hint names asking the user, with the question's id and both readings, when the code's intent is unknown, and a `don't:` line says not to stop at such a question but to note it for the user and take the next.

### Explore and mutation

Judging checks whether your tests notice a change to your code: a mutant no test catches, or a branch no test needs, becomes a question.
It can't find a bug the code and its tests agree on, as an input no test passes that the code gets wrong.
Explore looks for those, with inputs generated from the calls your tests made, in two ways:

- **Exports:** it calls each export with generated inputs, and a throw from a place no test covers becomes a question.
- **Properties:** it calls a property, and each input it fails becomes a question. A property is an exported function in a test file that returns `'passed'`, `'discarded'` or `'failed'` for an input, a throw counting as failed, such as "decoding what was encoded gives back the input". A Vitest test names it in `meta: { explores }`.

Properties pay off mostly for parsers, encoders and state machines, so judging alone is enough for most code.

## Why

A mutation score says how many mutants survived, but not what to do about each one.
crush turns every doubtful piece of code into one question, named by an id that survives edits, and an agent answers it with a test, simpler code or a justification that stays answered until the code under it moves.
It removes whole branches as well as changing values, so it finds code no test needs, not only values no test checks.
It runs inside Vitest as plain `vp test` runs of your own tests, with no separate runner, so judging sees the same setup, aliases and plugins your tests do.

## Tested on

crush is built and tested on Node 26.13.0 and Vite+ 1.7 with its bundled Vitest.
Its ports are checked for parity against ESLint and StrykerJS over this corpus, and hono and zod are the projects its record and judge are timed on:

- ESLint v10.15.0, Vite v8.3.8, TypeScript v5.6.3, Babel v7.25.7, Acorn 8.12.1, Prettier 3.3.3 and Vue core v3.5.45
- hono v4.13.19, Svelte 5.58.0, date-fns v4.4.0, zod v4.6.7, TanStack Query core 5.108.1 and Astro 7.4.13
- redux-saga 1.3.0, NestJS v10.4.4, TypeORM 0.3.20, RxJS 7.8.1, type-fest v4.26.1, Preact 10.24.2 and Excalidraw v0.17.0
- three.js r168, Jest v29.7.0, Vitest v5.1.1, babel-plugin-jsx v3.0.0, Deno v2.9.8, swc v1.16.22, Tailwind CSS v4.3.3 and cva v0.7.1

## Speed

<img src="https://raw.githubusercontent.com/whaaaley/crush-bench/14f8a0c/results.svg" width="100%" alt="Whole run per project, crush compared with StrykerJS">

[crush-bench](https://github.com/whaaaley/crush-bench) times crush against StrykerJS 10.1.1 over the same sources and the same test file, each tool's whole run three times in fresh processes, the fastest counting.
crush's run is a record then a judge; StrykerJS's is `stryker run` with its Vitest runner and per-test coverage.
The chart names the date, the crush commit, the Node version and the machine it was measured on, and crush-bench's README says how each workload is set up.

The two tools judge different changes, crush removing branches as well as changing values, so the figures compare whole runs, not the cost of each change.

## Known limits

crush can judge some code wrong, or not at all, in these cases:

- **Module state between reruns:** a mutant's rerun can leave module state a later test reads, so a later site can read survived where a fresh load would catch it.
- **Tests that leak globals:** a project's test files share one process per run with no isolation between files, so a test that sets a global and never restores it, as hono's `global.fetch` mock does, can change later files' verdicts.
- **Unsteady tests:** a test whose work differs between runs with nothing forced, as one deciding with `Math.random`, gives verdicts that can differ between judges; crush marks it unsteady and asks about its steps.
- **Generators:** an exported generator expression is captured by its arguments alone, since its body runs as the caller iterates, so explore seeds from its calls but the path checks never see them; an exported generator declaration isn't captured at all.
- **Captured async exports:** reading an async export's result attaches a handler, so in crush's baseline a rejection the test leaves unhandled isn't reported; the project's own `vp test` still reports it.
- **Explore is experimental:** its search, its findings and how it reports them may change, and nothing should gate on its output yet.
- **ES modules only:** every file but a `.cjs` one is read as an ES module, as ESLint does, and CommonJS isn't supported.

## Project structure

- `src/`: The engine, one folder per stage: `decisions/`, `crushes/`, `mutators/`, `graph/`, `collapse/`, `capture/`, `instrument/`, `record/`, `judge/`, `questions/`, `justify/`, `forks/`, `stresses/`, `explore/` and `parity/`, with shared helpers in `utils/`.
- `docs/` and `references/`: The docs this README links and the consumer setup `SKILL.md` points to.
- `scripts/`: The CI scripts the workflows run, and `check`, the format, lint and test gate.
- `tools.config.json`: The settings crush's own tools read, such as the reviewer saga runs.

## Testing instructions

- `vp run test:unit` and `vp run test:integration` at the root run the two suites.
- `vp run typecheck` at the root checks types.
- `vp run lint` and `vp run fmt` at the root check lint and formatting.
- `vp run konsistent` at the root checks the structure `konsistent.json` declares.

## Code style

Where the shared rules name a placeholder, this repository's value is:

- `<product>.tables.ts` is `src/crush.tables.ts`.

Load the skill for each kind of change:

- `crush` for reading a report or answering its questions.
- `konsistent` for `konsistent.json`.
- `test` for a suite.
- `write-skill` for `SKILL.md`.
- `write-docs` for this README or the docs.

## Pins

- `drizzle-orm` and `drizzle-kit` are held exactly to a 1.0 release candidate in `package.json`, since Drizzle's driver for Node's built-in `node:sqlite` ships only in the 1.0 line, and a prerelease promises nothing from one candidate to the next; both move together to the 1.0 release once it is published.
- `eslint` and `eslint-scope` are held exactly in `package.json` as dev dependencies, since the code-path and scope ports in `src/graph/cfg/` follow those releases line by line and `vp run parity:eslint` defines parity against them.
  Each moves only together with its port.
- `@stryker-mutator/instrumenter` is held exactly as a dev dependency in `package.json`, since `vp run parity:stryker` compares crush's ports with the mutants that one StrykerJS release makes, and a new release can change its mutators, so a bump is a deliberate step that reruns the check and sorts any new difference.

## Unsupported

Nothing has been proposed and declined yet.

## Contributing

1. Clone crush and run `vp install` at its root.
2. Run the checks in Testing instructions before each commit.
3. Write the commit message as a Conventional Commits subject.

A pull request runs `.github/workflows/check.yaml`, and each push to `main` runs `.github/workflows/release.yaml`, which publishes to npm and JSR and tags a release once those checks pass, all at package.json's major and minor with the run number as the patch, as `scripts/ci/release-version.sh` prints it.

## License

[MIT](LICENSE), copyright 2026 Dustin Dowell. Parts of the code and tests are translated from these projects:

- [ESLint](https://github.com/eslint/eslint) copyright OpenJS Foundation and other contributors (MIT): code-path analysis and its tests
- [eslint-scope](https://github.com/eslint/js/tree/main/packages/eslint-scope) copyright JS Foundation and other contributors (BSD-2-Clause): the scope referencer and its tests
- [StrykerJS](https://github.com/stryker-mutator/stryker-js) copyright Nico Jansen, Simon de Lang and the StrykerJS contributors (Apache-2.0): mutators
- Modifications copyright 2026 Dustin Dowell

Each project's full notice and license is in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
