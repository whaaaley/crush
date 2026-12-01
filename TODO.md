## release 0.2.0

### install and CI

- [ ] Install from the public repo in a fresh project outside the workspace, as the README's Install says, and fix whatever it trips on
- [ ] Try to make the integration suite faster, as by sharing one warm fixture run per file; it stays out of `check.yaml` and runs locally before each release, so its speed never blocks one

### graph name

- [ ] Rename `src/graph/dg/` so its name can't be read as a program dependence graph, which crush tried and removed: it holds files, exports, bindings and functions joined by loads, reads and calls, with no control or data dependence. The candidate is `src/graph/symbols/`, a symbol graph, with `dg.ts` as `symbols.ts`, its schema, keys and every import and doc renamed together and the decision log recording the choice; `module graph` (Vite's term for files alone), `pdg` and `sdg` stay rejected

### question loop

- [ ] Review the question loop from report to answer, as temper ran it: for each question kind, hand a blind agent, one with no crush context beyond the report and `SKILL.md`, a real question and ask what it would do next; where its action differs from the expected answer (a test, simpler code or a justification), change the question's wording, the report or `SKILL.md` until a fresh blind agent picks the expected action, keeping each kind's question, expected action and the agent's answer as a case
- [ ] Keep the timing parts of the completion line behind a flag or after the next step, so the first thing an agent reads is what to do next
- [ ] Check each next-step line with the blind agent too: from a command's output alone, it should pick the next command the loop expects

### speed against StrykerJS

- [ ] Time crush against StrykerJS 10.1.1 on the same projects as temper's `docs/speed.md` did: each tool's whole mutation run three times in fresh processes, the fastest counting, StrykerJS through its command runner and crush through `vp run record` and `vp run judge`, on at least two projects such as hono and zod, with the mutants both make named
- [ ] Add a Speed section to the README as fast-balanced-match does: a `crush-bench` repo holds the workloads, `results.json` and `scripts/chart.ts`, which writes `results.svg`, and the README embeds that SVG by its raw GitHub URL above a line naming the date, both versions, the machine and how each time was measured

## release 0.3.0

- [ ] Run tests that import cloudflare:test (workerd pool via @cloudflare/vitest-plugin) under record and judge; today a Worker's sources read 0%, with call questions its workerd tests already answer
- [ ] Publish to npm and JSR from `release.yaml` as fast-balanced-match does, as `@onclick/crush`; npm needs a built JavaScript copy, since Node strips no TypeScript inside `node_modules`, so the README's submodule install gives way to `vp add` once it ships
- [ ] Head the README with fast-balanced-match's four badges: the Release workflow, the npm version, the JSR version and the MIT license
- [ ] Add examples to the README: a small source and test, the question `vp run questions` prints for it, and each answer, a test, simpler code and a justification, as its code
- [ ] Judge each rerun in true isolation, reloading the test and its dependencies with only that mutant active, so no module state leaks between mutants; a clean-reference study found main judged 5 of 16 sites wrong through leaked state; first time a fresh reload per mutant on hono and zod, then choose between reloading every rerun and reloading only where a mutant writes module state, recording the choice against decision 4
- [ ] Release crush-lint 0.1 in its own public repo, then add it to crush as a git submodule and link it as a dev dependency again, restoring its rules in `vite.config.ts` and the disable comments 0.1 removed (decision 20)
- [ ] Bring `vitest-perf` back the same way, once it's released

## judging correctness and answers

- [ ] Capture exported generator declarations too: rebinding a declared generator after its declaration does not reach the calls a baseline makes, though the same wrap of a generator expression does; find why before choosing another form
- [ ] Give the question kinds the planted fixture never raises their own fixture under src/judge/fixtures, proven by an integration test: `call`, `matter`, `behavior`, `untested` and `explore`; and find why `behavior.ts` and `uncovered-case.ts` in `planted/failing` ask nothing, which `planted.integration.test.ts` lists as unbuilt

## speed and infrastructure

- [ ] basis.integration.test.ts "keeps every verdict when a test of its file that never ran changes" failed once in a full parallel integration run (1 of 275) and passed alone 5 times and in a full rerun; reproduce under load before changing anything
- [ ] Time `programAt` in src/parity/stryker/sides.ts on a real corpus
- [ ] hono accept.test.ts large-input test times out under crush (9.2 s against a 5 s limit) from counter overhead on an 800,000-character header: cut per-pass counter cost, or decide how a record scales a test timeout
- [ ] File-system edges and Vite resolver: move every fs read and write into \<area>.fs.ts edges with independent reads in Promise.all (clearGoneTestFiles existsSync included), switch reach to Vite resolve run once up front, testFilesIn to project.globTestFiles, proving reach graphs identical on crush and an aliased corpus project
- [ ] Replace every place crush reaches around Vite and Vitest with the Vite or Vitest API, behaviour proven identical: the file-system edges and Vite resolver still to build.
- [ ] Recording speed: hono 123 files took 64.3 s recorded against 17.3 s plain cold, measured before 850b9c6 and c74b361; the under-5-second target is unmet

## explore

- [ ] Explore feature: seed values crush's snapshot refuses but a replay can rebuild, a RegExp by its source, flags and lastIndex at least, so an export some call passed one is no longer left out
- [ ] Explore feature: explore a function an export returns, seeded from the calls the tests made on it with the maker's arguments beside them, so a factory's product is explored too
- [ ] Explore feature: find a thrown value that is no Error, which has no stack frame, by a site its export names, with capture recording it under that site so a test throwing it covers and answers it
- [ ] Explore feature: keep an answer to an explore question valid once its finding closes, recognizing the canonical id of a throw site or declared property a test still throws from or calls; today the record refuses such an answer as naming no question, so its author drops it
- [ ] Move explore into its own plugin, `crush-fuzz`, taking crush as a submodule, once those two land (decision 24)
- [ ] build implied, repeated-cases and wide-input on explore's captured arguments, as same-result and no-split already are
- [ ] Deno consumers: deno check never loads the plugin's TaskMeta types, and importing crush's task-meta.d.ts pulls in zod and drizzle-orm, which Deno cannot resolve; give the TaskMeta augmentation a dependency-free file a Deno project can import
- [ ] Explore resize: a drawn undefined element is treated as nothing to copy, so an array holding undefined never grows by copying it; insert the drawn value and keep the undefined check only for the no-donor case
- [ ] Triage the 3 findings of the 3-hour self-explore at 7645990: factsOf reach.operations.ts:254 (an ExportNamedDeclaration inside specifiers, the array-element donor fix in 1b68020 may close it), instrumented errors.ts:8 (an AST whose positions run past its source), parsedOf ast.testing.ts:7 (a test helper failing on purpose)

## graph

- [ ] A Vue component's `<script src="./logic.ts">` leaves `logic.ts` unreached in the graph, so crush asks to remove live code (reach.ts:127)
- [ ] The planner reads only `.ts` and `.tsx`, so `.mts`, `.cts` and `.jsx` under `jsx: true` plan nothing and escape judging silently (plugin.ts:63)
- [ ] Let a consumer leave local scripts, benches and gitignored build output out of the whole-project map, as git submodules already are
- [ ] Credit a pattern read through a hook or an it.each case to the tests it actually covers (a hook's own group, each case's key) rather than shielding every test in its file from removal, so an idle test beside such a reader is still flagged
- [ ] Pattern readers still miss in one real layout: removal questions for tests reading exported patterns directly in their it body, though the removal fixture passes; find where the layout differs (label path, re-export, binding) with a fixture of it first
- [ ] Code paths differ from ESLint on some switches whose default is not last, in unreachable code, as function\* f() { return; switch ((x)) { default: case null: g } }: 154 of the reviewer's fuzz inputs (about 1.4%), none in the 1,814 parity files; cause not found and the rest not classified
- [ ] Scopes differ from eslint-scope where a for-in or for-of declaration sits inside a function in a pattern's default or computed key, since its writes skip the pattern's buffer (scopes.ts exit, const buffer = null): 129 of 2,005 fuzz snippets differ, two shrunk and showing this, 127 unclassified, 0 in the 1,814 parity files; already on main before 2026-11-24
- [ ] isFalsy and leavesOf in src/mutators/outcome.mutator.ts recurse, so a return of 9,000 nested assertions or ternary arms throws RangeError under cfgOf, where 3,000 pass
- [ ] Ternary, else-if and assignment chains of 9,000 segfault node under cfgOf, where 3,000 pass; cause not looked for
- [ ] cfgOf over an optional chain of 9,000 takes 17 s and of 3,000 takes 1.6 s, quadratic or worse; cause not looked for
- [ ] No test reaches the cfg errors factsIn, projectResolverOf, plugin.ts and parity/stryker/sides.ts hand on, since no input a project holds causes one

## judging speed

- [ ] Remove the read sequences, a part's sequence field and the read_sequences table, which the once-per-site judge always writes empty
