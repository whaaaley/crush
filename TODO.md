## release 0.2.0

### install and CI

- [ ] Install from the public repo in a fresh project outside the workspace, as the README's Install says, and fix whatever it trips on
- [x] `record.integration.test.ts` "hands the runner its settings through Vitest rather than the environment" fails when `CRUSH_PARITY_FOLDER` is set in the calling environment, as CI's check job set it: build the spawned run's environment from nothing the caller set, or make the assertion read only crush's own keys
- [ ] Try to make the integration suite faster, as by sharing one warm fixture run per file; it stays out of `check.yaml` and runs locally before each release, so its speed never blocks one

### no wrappers

- [x] Remove `src/clients/cli/`: `judge:related` and `questions:related` read Vitest's `related` filter as explore does, `judge:redundant` becomes a `judgeProject` option, and `stresses` a Vitest project printing its rows as annotations
- [x] Move crush's own `CRUSH_PARITY_FOLDER` and `CRUSH_EXPLORE_*` into plugin config in its `vite.config.ts`, so nothing reads a `CRUSH_` variable, and drop the env-leak test's caller-key allowance with them
- [x] Update the README's Usage, `references/consumer-setup.md` and the hints to the plain `vp test` tasks

### graph name

- [ ] Rename `src/graph/dg/` so its name can't be read as a program dependence graph, which crush tried and removed: it holds files, exports, bindings and functions joined by loads, reads and calls, with no control or data dependence. The candidate is `src/graph/symbols/`, a symbol graph, with `dg.ts` as `symbols.ts`, its schema, keys and every import and doc renamed together and the decision log recording the choice; `module graph` (Vite's term for files alone), `pdg` and `sdg` stay rejected

### question loop

- [ ] Review the question loop from report to answer, as temper ran it: for each question kind, hand a blind agent, one with no crush context beyond the report and `SKILL.md`, a real question and ask what it would do next; where its action differs from the expected answer (a test, simpler code or a justification), change the question's wording, the report or `SKILL.md` until a fresh blind agent picks the expected action, keeping each kind's question, expected action and the agent's answer as a case
- [x] End `record` and `record:related` with the next step on one line: how many test files were recorded and failed, then `vp run judge` (or `judge:related <paths>` after a related record); today the line is timings only
- [x] End `judge`, `judge:related` and `judge:redundant` with the open question count by kind and `vp run questions` (or `questions:related <paths>`); today the line is timings only, and a failed run prints only `judge failed`
- [x] End `questions` with the loop's next step: answer each question as its printed answers say, then `vp run record:related <paths>` for the edited files, or say that none are open
- [x] Give `explore` and `explore:related` a completion line: targets searched, findings saved and `vp run questions`; today it prints no summary
- [x] Name the next command in every refusal the way explore's stale-record one does: a stale or missing record, a record still holding markers, a run stopped by a signal, a usage error
- [ ] Keep the timing parts of the completion line behind a flag or after the next step, so the first thing an agent reads is what to do next
- [ ] Check each next-step line with the blind agent too: from a command's output alone, it should pick the next command the loop expects

### speed against StrykerJS

- [ ] Time crush against StrykerJS 10.1.1 on the same projects as temper's `docs/speed.md` did: each tool's whole mutation run three times in fresh processes, the fastest counting, StrykerJS through its command runner and crush through `vp run record` and `vp run judge`, on at least two projects such as hono and zod, with the mutants both make named
- [ ] Add a Speed section to the README as fast-balanced-match does: a `crush-bench` repo holds the workloads, `results.json` and `scripts/chart.ts`, which writes `results.svg`, and the README embeds that SVG by its raw GitHub URL above a line naming the date, both versions, the machine and how each time was measured

### justifications

- [x] Report a stale justification apart from a new question, naming what moved: the code under it or its verdict reads; today a moved basis re-asks the question as new, so a refill script re-accepts every reason unread
- [x] Refresh a justification by writing `refresh` as its basis: the next questions run writes the current basis in its place and accepts it, rewriting only entries so marked
- [x] List every accepted justification in the report with its reason, so a reviewer can audit reasons without reading each test file

### explore moves out

- [x] Expose what explore reads as a public API: each export's captured calls and the plan's fork counters, read without reaching into the record's tables (decision 24)
- [x] Let another plugin add questions that `vp run questions` shows, so explore's findings can come from outside crush (decision 24)

## release 0.3.0

- [ ] Publish to npm and JSR from `release.yaml` as fast-balanced-match does, as `@onclick/crush`; npm needs a built JavaScript copy, since Node strips no TypeScript inside `node_modules`, so the README's submodule install gives way to `vp add` once it ships
- [ ] Head the README with fast-balanced-match's four badges: the Release workflow, the npm version, the JSR version and the MIT license
- [ ] Add examples to the README: a small source and test, the question `vp run questions` prints for it, and each answer, a test, simpler code and a justification, as its code
- [ ] Judge each rerun in true isolation, reloading the test and its dependencies with only that mutant active, so no module state leaks between mutants; a clean-reference study found main judged 5 of 16 sites wrong through leaked state; first time a fresh reload per mutant on hono and zod, then choose between reloading every rerun and reloading only where a mutant writes module state, recording the choice against decision 4
- [ ] Release crush-lint 0.1 in its own public repo, then add it to crush as a git submodule and link it as a dev dependency again, restoring its rules in `vite.config.ts` and the disable comments 0.1 removed (decision 20)
- [ ] Bring `vitest-perf` back the same way, once it's released

## judging correctness and answers

- [ ] Keep justification bases across reporting-only crush changes: today the rules key holds recordVersion and the hash of every crush source, so a reporting-only table or source edit reopens every justified question; decide a narrower invalidation policy before changing it
- [ ] Leave meta.steps and meta.answers out of verdict bases, as meta.justifies text already is, so editing them stales no justification
- [ ] `sets up each command as one project with its own settings` in src/judge/edges/plugin.test.ts reads unsteady, so it states no step count; find the state it keeps between runs
- [ ] Capture generator exports without changing their behaviour; a `yield*` wrapper was backed out for skipping `finally` cleanup on an early return (see the decision log)
- [ ] Explore feature: seed values crush's snapshot refuses but a replay can rebuild, a RegExp by its source, flags and lastIndex at least, so an export some call passed one is no longer left out
- [ ] Explore feature: explore a function an export returns, seeded from the calls the tests made on it with the maker's arguments beside them, so a factory's product is explored too
- [ ] Explore feature: find a thrown value that is no Error, which has no stack frame, by a site its export names, with capture recording it under that site so a test throwing it covers and answers it
- [ ] Explore feature: keep an answer to an explore question valid once its finding closes, recognizing the canonical id of a throw site or declared property a test still throws from or calls; today the record refuses such an answer as naming no question, so its author drops it
- [ ] pin runner.ts:351-372 with a two-file one-worker stale-plan test; pin the setImmediate wait in strays.test.ts; in sides.ts drop or test the per-parser level and time programAt on a real corpus
- [ ] Refuse an unsteady test as a rider: hono src/types.test.ts uses Math.random to decide next(), so cold runs differ at 8 compose.dispatch sites; crush already sees such a test as unsteady
- [ ] Run tests that import cloudflare:test (workerd pool via @cloudflare/vitest-plugin) under record and judge; today a Worker's sources read 0%, with call questions its workerd tests already answer
- [ ] Document how one test answers several questions: meta.answers is one string, and an array fails the record with "meta.answers must be text"
- [ ] Give every report question kind and removal rule its own fixture under src/judge/fixtures, proven by an integration test that records it; removal had none until the removal fixture, and the planted fixtures still lack their expectations test
- [ ] A justification's basis includes its written position, so the basis printed with the question is stale once the entry is written and only a second record prints the accepted one
- [ ] One justification basis can change on every record with no edit while its siblings stay stable, so that site's verdict likely varies between judge runs; reproduce, then make the basis read only what is deterministic
- [ ] konsistent.json leaves every edges folder out of its test-file rule unjustified; the user's rule is that each source has a test file unless justified. Pure logic with no test beside it includes baselineMsOf in judge/edges/speed.ts
- [ ] Record the calls a same-result or no-split verdict leaves out for uncloneable arguments, and say so in the question, so a reason resting on calls crush never compared shows as unproven (dg reachChangesOf, 2026-11-26)

## speed and infrastructure

- [ ] hono accept.test.ts large-input test times out under crush (9.2 s against a 5 s limit) from counter overhead on an 800,000-character header: cut per-pass counter cost, or decide how a record scales a test timeout
- [ ] File-system edges and Vite resolver: move every fs read and write into \<area>.fs.ts edges with independent reads in Promise.all (clearGoneTestFiles existsSync included), switch reach to Vite resolve run once up front, testFilesIn to project.globTestFiles, proving reach graphs identical on crush and an aliased corpus project
- [ ] Replace every place crush reaches around Vite and Vitest with the Vite or Vitest API, behaviour proven identical: the file-system edges and Vite resolver still to build.
- [ ] Recording speed: hono 123 files took 64.3 s recorded against 17.3 s plain cold, measured before 850b9c6 and c74b361; the under-5-second target is unmet

## explore

- [ ] Move explore into its own plugin, `crush-fuzz`, taking crush as a submodule, once those two land (decision 24)
- [ ] no-split asks of no loop condition, per decision 22: no `while`, `do...while` or `for` test and no `for...of` or `for...in` iteration, with a test per loop kind
- [ ] build implied, repeated-cases and wide-input on explore's captured arguments, as same-result and no-split already are
- [ ] Deno consumers: deno check never loads the plugin's TaskMeta types, and importing crush's task-meta.d.ts pulls in zod and drizzle-orm, which Deno cannot resolve; give the TaskMeta augmentation a dependency-free file a Deno project can import
- [ ] Explore resize: a drawn undefined element is treated as nothing to copy, so an array holding undefined never grows by copying it; insert the drawn value and keep the undefined check only for the no-donor case
- [ ] Triage the 3 findings of the 3-hour self-explore at 7645990: factsOf reach.operations.ts:254 (an ExportNamedDeclaration inside specifiers, the array-element donor fix in 1b68020 may close it), instrumented errors.ts:8 (an AST whose positions run past its source), parsedOf ast.testing.ts:7 (a test helper failing on purpose)

## graph

- [ ] Let a consumer leave local scripts, benches and gitignored build output out of the whole-project map, as git submodules already are
- [ ] Credit a pattern read through a hook or an it.each case to the tests it actually covers (a hook's own group, each case's key) rather than shielding every test in its file from removal, so an idle test beside such a reader is still flagged
- [ ] Pattern readers still miss in one real layout: removal questions for tests reading exported patterns directly in their it body, though the removal fixture passes; find where the layout differs (label path, re-export, binding) with a fixture of it first
- [x] resolve CRUSH_PARITY_PORTS and CRUSH_PARITY_STRYKER_PORTS like the folders and fix README.md:32 and both parity schema comments
- [ ] Code paths differ from ESLint on some switches whose default is not last, in unreachable code, as function\* f() { return; switch ((x)) { default: case null: g } }: 154 of the reviewer's fuzz inputs (about 1.4%), none in the 1,814 parity files; cause not found and the rest not classified
- [ ] Scopes differ from eslint-scope where a for-in or for-of declaration sits inside a function in a pattern's default or computed key, since its writes skip the pattern's buffer (scopes.ts exit, const buffer = null): 129 of 2,005 fuzz snippets differ, two shrunk and showing this, 127 unclassified, 0 in the 1,814 parity files; already on main before 2026-11-24
- [ ] isFalsy and leavesOf in src/mutators/outcome.mutator.ts recurse, so a return of 9,000 nested assertions or ternary arms throws RangeError under cfgOf, where 3,000 pass
- [ ] Ternary, else-if and assignment chains of 9,000 segfault node under cfgOf, where 3,000 pass; cause not looked for
- [ ] cfgOf over an optional chain of 9,000 takes 17 s and of 3,000 takes 1.6 s, quadratic or worse; cause not looked for
- [ ] No test reaches the cfg errors factsIn, projectResolverOf, plugin.ts and parity/stryker/sides.ts hand on, since no input a project holds causes one

## judging speed

- [ ] Remove the read sequences, a part's sequence field and the read_sequences table, which the once-per-site judge always writes empty
