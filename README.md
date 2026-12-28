# crush

[![Release](https://github.com/whaaaley/crush/actions/workflows/release.yaml/badge.svg)](https://github.com/whaaaley/crush/actions/workflows/release.yaml)
[![npm](https://img.shields.io/npm/v/@whaaaley/crush)](https://www.npmjs.com/package/@whaaaley/crush)
[![JSR](https://jsr.io/badges/@whaaaley/crush)](https://jsr.io/@whaaaley/crush)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**Shows which parts of your TypeScript code no test would miss.**

Crush is a mutation testing tool for TypeScript projects that test with Vitest.
It changes your code one place at a time, removing a branch or changing a value, and runs your tests against each change.
A change that no test notices becomes a question, and you or an agent answer it with a new test, simpler code, or a written justification.
Each question has an id that stays the same across unrelated edits, so an answer can name the question it settles.

Crush runs as a Vite plugin and a set of Vitest projects in your own `vite.config.ts`, so its commands are ordinary `vp test` runs of your own tests; [Install](#install) shows the setup and [Usage](#usage) the commands.
Separate docs cover [the entries a project declares](docs/entries.md), [the stresses a report counts](docs/stresses.md) and [parity with ESLint and StrykerJS](docs/parity.md), and [SKILL.md](SKILL.md) covers answering a report.

## Background

Crush runs on Node and Vitest through Vite+.
It parses code with oxc and keeps its record in SQLite through Drizzle.

A run goes through these stages, each in its own folder under `src/`:

- **Graphs:** it builds each file's control-flow graph from ESLint's code paths over oxc's syntax tree, and one dependency graph of the whole project's files, exports, bindings and functions, joined by the loads, reads and calls between them.
- **Decisions:** it finds every place the code can go more than one way, using the decision kinds in `src/decisions/`.
- **Changes:** it removes one side of a decision at a time with the crushes in `src/crushes/`, and changes one value at a time with the mutators in `src/mutators/`.
- **Collapse:** it combines the removals that judging verified and that fit together into the simpler source the report shows, with `src/collapse/`.
- **Questions:** it asks one question per open item in `src/questions/`, each named by an id made of its kind, file, function and code rather than a line number.
- **Record:** it keeps what only a run can know in `.crush/record.db`, whose tables `src/crush.tables.ts` defines; a record in an older or newer record format is deleted and rebuilt, since every row can be recorded again.

## Install

You need Node, Vite+ (`vp`), and a project under git whose tests run in Vitest.

Install crush from npm or JSR as a dev dependency:

```sh
npm install --save-dev @whaaaley/crush
jsr add --dev @whaaaley/crush
```

Crush lists `vite-plus` as a peer dependency, so it uses your project's own copy, and its runs and your tests share one Vitest.

Then set it up in two files, as [references/consumer-setup.md](references/consumer-setup.md) shows in full:

1. In `vite.config.ts`, import crush's projects from `@whaaaley/crush` and add them to your test projects.
2. In `package.json`, add crush's tasks, copying each one's reporter settings from the reference, since record and judge report through `@whaaaley/crush/reporter`, questions through `@whaaaley/crush/hints`, and stresses through Vitest's own reporter.

## Usage

Run each command from the root of the project crush is set up in, and let one finish before starting the next.
A normal pass is `vp run record`, then `vp run judge`, then `vp run questions`.

- `vp run record`: Runs your tests once and saves what they do as the baseline.
- `vp run record:related <paths>`: Records only the test files those paths reach, keeping the rest of the record.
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
When that code changes, the justification is reported apart from new questions, and setting its basis back to `refresh` accepts it again if the reason still holds.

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

Record, judge and questions end with a blank line, then a `hint:` line, a `skill:` line, one or more `don't:` lines and a `next:` line, which names one command to run as printed.
Stresses prints none, since its output is the work.
A related run names the related task, as `vp run judge:related <paths>` after `vp run record:related <paths>`.

| Command and state            | `next:` names                                                                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| record, a test failed        | fixing each failing test, then `vp run record` again                                                                                      |
| record, passed               | `vp run judge`                                                                                                                            |
| judge, a test failed         | fixing each failure, then `vp run judge` again                                                                                            |
| judge, passed                | `vp run questions`                                                                                                                        |
| questions, some open         | answering the first open question, in its file, then `vp run record:related <file>`, `vp run judge:related <file>` and `vp run questions` |
| questions, open, no file     | answering them from the top, then `vp run record`, `vp run judge` and `vp run questions`                                                  |
| questions, none open, failed | fixing each failure printed, then `vp run questions` again                                                                                |
| questions, none open, passed | done, and `vp run judge:redundant`                                                                                                        |

The questions hint names asking the user, with the question's id and both readings, when the code's intent is unknown, and a `don't:` line says not to stop at such a question but to note it for the user and take the next.

### Plugins

Judging checks whether your tests notice a change to your code: a mutant no test catches, or a branch no test needs, becomes a question.
It can't find a bug the code and its tests agree on, as an input no test passes that the code gets wrong.
A plugin such as crush-fuzz looks for those through `@whaaaley/crush/api`, and each finding it saves becomes a question that names the plugin.
A plugin declares `@whaaaley/crush` as a peer on the crush minor it was built against, so a crush minor that changes the API refuses the install.

## Why

A mutation score counts how many changes your tests missed, but it does not say what to do about each one.
Crush turns each missed change into a question with one of three answers: a test that catches it, simpler code that removes it, or a justification saying why no input can.
Each question keeps its id across unrelated edits, so an answer stays attached to its question, and it holds until the code or evidence it rests on changes.

Crush removes whole branches as well as changing values, so it finds code no test needs, not only values no test checks.
It runs inside Vitest as ordinary `vp test` runs of your own tests, so judging uses the same setup, aliases and plugins your tests do.

## Tested on

Crush is built and tested on the Node version in `.node-version` and the Vite+ version in `package.json`, with Vite+'s bundled Vitest.

Its ports of ESLint's code paths and StrykerJS's mutators are checked for parity against those tools over this set of projects:

- ESLint v10.15.0, Vite v8.3.8, TypeScript v5.6.3, Babel v7.25.7, Acorn 8.12.1, Prettier 3.3.3 and Vue core v3.5.45
- hono v4.13.19, Svelte 5.58.0, date-fns v4.4.0, zod v4.6.7, TanStack Query core 5.108.1 and Astro 7.4.13
- redux-saga 1.3.0, NestJS v10.4.4, TypeORM 0.3.20, RxJS 7.8.1, type-fest v4.26.1, Preact 10.24.2 and Excalidraw v0.17.0
- three.js r168, Jest v29.7.0, Vitest v5.1.1, babel-plugin-jsx v3.0.0, Deno v2.9.8, swc v1.16.22, Tailwind CSS v4.3.3 and cva v0.7.1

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
- **Unsteady tests:** a test that does different work on different runs, such as one that branches on `Math.random`, can get different verdicts from one judge to the next; crush marks such a test unsteady and asks about its steps.
- **Generators:** crush captures an exported generator expression by its arguments only, because its body runs later as the caller iterates, so a plugin can seed inputs from its calls but the path checks never see its body; an exported generator declaration is not captured at all.
- **Async exports:** crush attaches a handler when it reads an async export's result, so a rejection the test leaves unhandled is not reported in crush's baseline; your own `vp test` still reports it.
- **Conversions no test needs:** crush asks nothing about a `String(...)` or `Number(...)` call that gave back its argument unchanged in every call your tests made, since most serve the type checker alone; so it also stays silent where your tests never pass the value that needs converting.
- **Tests that count justifications:** a verdict is judged again when a justification its tests read changes; crush misses a test that takes the list while its file loads, without naming `meta` or `justifies` in its own code, and then reads only how many entries it holds or finds the one it looks for missing.
- **ES modules only:** crush reads every file except a `.cjs` file as an ES module, as ESLint does, and does not support CommonJS.

## Project structure

- `src/`: the engine, with one folder per stage: `decisions/`, `crushes/`, `mutators/`, `graph/`, `collapse/`, `capture/`, `instrument/`, `record/`, `judge/`, `questions/`, `justify/`, `forks/`, `stresses/` and `parity/`, plus shared helpers in `utils/` and the record's tables in `crush.tables.ts`.
- `migrations/main/`: the record database's migrations, generated from `src/crush.tables.ts` by Drizzle.
- `docs/` and `references/`: the docs this README links, and the setup reference `SKILL.md` points to.
- `scripts/`: `check`, which runs the format, lint and test checks, plus the release scripts in `ci/` that the workflows run and the secrets script in `github/`.
- `vite.config.ts`: crush's own lint, format and test settings, and the Vitest projects each check runs.

## Testing instructions

Run every command from the repository root.

- `vp run test:unit`: The unit suite.
- `vp run test:integration`: The integration suite, which runs crush end to end on sample projects and takes longer.
- `vp run typecheck`: Types, with `tsc`.
- `vp run lint`: Lint, failing on any warning.
- `vp run fmt`: Formatting, without rewriting any file.
- `vp run konsistent`: The file layout `konsistent.json` declares.

`scripts/check lint` runs the last four together, `scripts/check test` runs the unit suite, `scripts/check cov` runs it with a coverage report, and `scripts/check integration` runs the integration suite.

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
- **`eslint` and `eslint-scope`** are dev dependencies that crush's code-path and scope ports in `src/graph/cfg/` follow line by line, and `vp run parity:eslint` checks crush against them. Each moves only together with its port.
- **`@vitest/coverage-istanbul`** is held at the exact release of the Vitest that Vite+ runs, since it refuses to start beside any other. It moves together with `vite-plus`.
- **`@stryker-mutator/instrumenter`** is a dev dependency that `vp run parity:stryker` compares crush's mutators against. A new release can change its mutators, so moving it means rerunning that check and sorting out each new difference.

## Unsupported

This section lists features that were proposed and declined, with the reason for each.
None has been declined so far.

## Contributing

1. Clone crush, then run `vp install` and `vp run install-hooks` at its root.
2. Before each commit, run the checks in [Testing instructions](#testing-instructions).
3. Write each commit message as a [Conventional Commits](https://www.conventionalcommits.org/) subject, such as `fix: ...` or `feat: ...`; the commit hook checks it with [motto](https://github.com/whaaaley/motto), which passes only the subjects git writes itself, such as a revert, unchecked.

A pull request runs `.github/workflows/check.yaml`.
Each push to `main` runs `.github/workflows/release.yaml`, which runs the same checks.
Once they pass, [cadence](https://github.com/whaaaley/cadence) reads the next version from the commits, tags it and makes the GitHub release, and that version is then published to npm and JSR.
The version in `package.json` and `jsr.json` is a placeholder that CI replaces.

## License

Crush is released under the [MIT license](LICENSE), copyright 2026 Dustin Dowell.

Parts of its code and tests are translated from these projects, each under its own license:

- [ESLint](https://github.com/eslint/eslint) copyright OpenJS Foundation and other contributors (MIT): code-path analysis and its tests
- [eslint-scope](https://github.com/eslint/js/tree/main/packages/eslint-scope) copyright JS Foundation and other contributors (BSD-2-Clause): the scope referencer and its tests
- [StrykerJS](https://github.com/stryker-mutator/stryker-js) copyright Nico Jansen, Simon de Lang and the StrykerJS contributors (Apache-2.0): mutators

Each project's full notice and license is in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
