# crush plan

Organized by domain. crush is one package that runs as a Vitest plugin: each domain under `src/` keeps its pure operations beside their tests and its side effects in an `edges/` folder, which integration tests cover. The tree below says what each file holds, the commands and speed figures follow, and the decision log at the end says why crush is built this way. [`TODO.md`](TODO.md) lists what's left to build.

```text
crush/
  LICENSE                         MIT, copyright Dustin Dowell
  THIRD_PARTY_NOTICES.md          the notices of the projects crush's ports come from
  README.md                       what it is, how to install and run it, and links to this file and TODO.md; AGENTS.md and CLAUDE.md link to it
  PLAN.md                         this file
  TODO.md                         what's left to build, by release, then by domain
  SKILL.md                        how an agent answers crush's questions
  docs/                           entries, stresses and parity, linked from the README
  references/                     the consumer setup the skill links
  .github/workflows/              check.yaml runs each check as its own job on a pull request; release.yaml calls it, then tags v0.1.<run number>
  scripts/ci/                     create-release.sh, which tags and writes a release's notes from the commits since the last tag
  .node-version                   the Node version CI sets up
  .crush/
    record.db                     the project's record; delete it to reset
  src/
    # catalogues
    decisions/
      decide.ts                 the shared tools every kind calls: add, decideTest and the sides, built from ESLint's code paths
      forks.decision.ts         if, ternary, while, doWhile, for, callback
      shorts.decision.ts        short, logicalAssign, optional, valueDefault
      switches.decision.ts      case, switchDefault
      loops.decision.ts         forOf, forIn, forAwait, iterate, iteratorClose
      throws.decision.ts        mayThrow, catch, finallyOverride
      values.decision.ts        coerce, notFound, oddResult, await, yield, dispatch, nonNull, privateBrand, dispose, destructure, classHeritage, superCall
      kinds.ts                  every decision kind, with whether ESLint's code paths fork there or crush reads it
      decisions.ts              the list the walk dispatches on, each kind with its source (eslint or crush), not a barrel
        - kinds, DecisionKind: every decision kind, with whether ESLint's code paths fork there or crush reads it
        - Fork, forksOf: a decision carrying a probe, the forks among a file's decisions
        - decisionCollector: hands each visit of the CFG's one walk to every topic, and resolves the decisions once the paths exist
        - decisionsOf: a file's decisions from a walk of its own, for a caller holding the paths already
        - ownerAt: the named functions and classes holding an offset, outermost first
        - Decision, Sides, parameterNamesOf: passed on from decide.ts

    crushes/
      force-fork.crush.ts       if, ternary, short, logicalAssign, while, for, doWhile
      loop-once.crush.ts        while, for, forOf, forIn
      drop-operand.crush.ts     operand
      switch-case.crush.ts      case, switchDefault
      default-value.crush.ts    valueDefault
      optional-chain.crush.ts   optional
      callback.crush.ts         callback
      crush.ts                  what one removal is
        - Edit: a span at the source's original offsets and the text a removal leaves there
        - Dedent: lines an unwrapped block leaves too deep, and how far to move them out
        - Forced: what judging forces a decision's point to, true, false, or once for a loop's repeat side
        - Site: the decision, the side, the span its question names, and its forced, edits and dedents
        - CrushInput: the source, its tree, its forks and its shape, what every crush reads
        - Crush: a kind of removal, its name, its decision kinds and its sitesIn
        - forksFor: the forks of a crush's own kinds, so no crush walks the tree
        - replaced: a site that is one span replaced, folding nothing around it
      fold.ts                   the shared folds every crush builds its edits from
        - Shape, shapeOf: a file's text and each node's parent and slot, which the tree does not carry
        - Fold: a removal's edits and dedents
        - removed: a statement gone from its list, an alternate gone with its else, an empty block where one is needed
        - kept: a statement folded to the branch it takes, its block unwrapped and moved out, dead code after an exit dropped
        - keptBranch: a ternary folded to one arm, parenthesized only where it would open a statement
        - keptLeft, keptRight: a short-circuit folded to the side that stays
        - sidesOf: each side of a short-circuit with its own parentheses
        - outerOf: a node with the parentheses written around it
        - groupingOf: parentheses that only grouped a folded expression, dropped when what stays is plain
        - removedClause, isOnlyLabeled: a switch clause gone whole when only its label reaches it
        - headCloseOf: a loop head's closing parenthesis, skipping comments
        - labeledStartOf: where a loop starts with its labels, for a block put around it
        - flagNameOf: a name for a loop's flag the file never writes
        - jumpsIn: whether a loop body breaks or continues the loop itself
        - indentAt: the indentation of the line an offset sits on
        - indentPattern, lineRestPattern, blankPattern, spacePattern, wordPattern: the patterns the folds read text by
      crush.names.ts            every crush's name in the order crushes lists them, read by the record's check
      crushes.ts                the list collapse iterates, not a barrel
        - crushes: every crush kind, each claiming the decision kinds it removes

    mutators/
      # on
      arithmetic-operator.mutator.ts     stryker
      array-declaration.mutator.ts       stryker
      assignment-operator.mutator.ts     stryker
      equality-operator.mutator.ts       stryker
      method-expression.mutator.ts       stryker
      object-literal.mutator.ts          stryker
      regex.mutator.ts                   stryker
      unary-operator.mutator.ts          stryker
      switch-default.mutator.ts          cfg, switchDefault
      unbound-call.mutator.ts            cfg, dispatch
      disposal.mutator.ts                cfg, dispose
      yield-value.mutator.ts             cfg, yield
      number-literal.mutator.ts          pit
      bitwise-operator.mutator.ts        pit
      power-operator.mutator.ts          mutmut
      plain-assignment.mutator.ts        mutmut
      loop-exit.mutator.ts               mutmut

      # on, with filters
      arrow-function.mutator.ts          stryker           - skip a filter, some, every or find callback (covered by crushes)
      block-statement.mutator.ts         stryker           - skip a fork side's block (covered by crushes)
      boolean-literal.mutator.ts         stryker           - skip a ! inside a fork test (covered by crushes)
      conditional-expression.mutator.ts  stryker           - skip a fork's own test (covered by crushes)
      string-literal.mutator.ts          stryker           - skip a string compared with === or !== inside a fork test (covered by crushes)
      update-operator.mutator.ts         stryker           - skip a loop's own counter (covered by crushes)
      await-expression.mutator.ts        cfg, await        - skip an await inside a fork test (covered by crushes)
      coercion.mutator.ts                cfg, coerce       - skip a String, Number or Boolean call inside a fork test (equivalent)
      missing-lookup.mutator.ts          cfg, notFound     - skip a lookup whose result feeds ?? (covered by crushes)
      thrown-call.mutator.ts             cfg, mayThrow     - skip a call inside a fork side (covered by crushes)
      odd-number.mutator.ts              cfg, oddResult    - skip a number parse inside a fork test (covered by crushes)
      short-iteration.mutator.ts         cfg, iterate      - skip a for...of that reads every item (covered by crushes)
      empty-destructuring.mutator.ts     cfg, destructure  - skip a destructured binding nothing reads (equivalent)
      private-brand.mutator.ts           cfg, privateBrand - skip a #x in check inside a fork test (covered by crushes)
      empty-return.mutator.ts            pit               - skip a return inside a fork side (covered by crushes)

      # on
      sync-iteration.mutator.ts          cfg, forAwait     - off by default; any for await, which no crush asks at once a test runs two items
      operand-deletion.mutator.ts        laurent           - an operand of + or *, which ArithmeticOperator does not cover on a string + or where its swap is caught
      nested-condition.mutator.ts        crush, nested      - an if nested in an if, kept: its mutant can outlive the crush questions at its span when its deviations cancel in one loop (zod v3 types.ts:1590)
      outcome.mutator.ts                 crush, outcome      - a leaf's wrong return value, a throw dropped, kept by the direction note

      # not in crush (covered by crushes, or archived)
      LogicalOperator                    stryker, short    - any && or || (covered by crushes)
      OptionalChaining                   stryker, optional - any optional chain (covered by crushes)
      LogicalTernary                     crush, ternary      - archived: its swap cannot outlive the crush questions at its span

      mutator.ts                         a mutator and its parts, each part tagged with the node type it reads (null for every type); mutationsOf runs one mutator on a node
      mutator.names.ts                   every mutator's name, as excludedMutators takes it
      mutators.ts                        the list the instrumenter iterates, not a barrel; partsAt picks a node's parts by its type, in mutator order

    graph/
      cfg/                          the control-flow graphs, with ESLint's code paths and scopes ported in
        code-paths/                 ESLint 10.15.0's code-path analysis, ported (MIT)
        scopes/                     eslint-scope 9.1.2's scopes and references, ported (BSD)
        paths.ts                    the CFG, references and scopes, in one walk that also tells every listener a caller adds
        functions.ts                every function a file declares
        entries.ts                  the project's entry points
        cfg.ts                      one file's CFG, with the decisions and sites its walk found
        throws.integration.test.ts  no cfg source throws, nor takes a value from outside that is not listed there
        (each with its tests; ssa.ts left out, the prover's)
      dg/                           the project's dependency graph: files, exports, bindings, functions and namespaces, and the loads, reads and calls between them
        file.ts                     one file's part of the graph and the file tree both stages read, its imports left unresolved, collected as a listener on the file's one walk
        file.testing.ts             a parsed file's scan as the graph reads it, for the tests
        dg.ts                       the graph joined from every file's part, star names worked out once per loop of stars, and reachedFrom, the walk
        dg.schema.ts                a graph node and edge as the record keeps them
        keys.ts                     the graph's node keys, one encoder and decoder pair
        resolve.operations.ts       normalizes graph paths and looks up relative Stryker imports
      unused/                       what nothing uses: remove, unexport, test, or only tests reach it
        tests.ts                    a test file's tests, hooks and groups, and which body each runs
        unused.ts                   the questions of the joined graph, and the record's rows and changes
      walk/
        walk.ts                     the one walk of a file's tree, telling each listener of every node it enters and leaves, on a stack of its own

    forks/                          the fork plugins a project names, and the forks they add
      forks.operations.ts
      forks.schema.ts

    justify/                        justifications: accepted mutants with their reasons
      justify.operations.ts
      justify.schema.ts
      edges/load.ts                 reads meta.justifies from each function's describe through Vitest
      edges/refresh.fs.ts           writes the current basis over an entry's refresh basis in its test file

    capture/                        each export's calls in every baseline: arguments, the value returned or thrown, the fork sides taken, by test
      capture.operations.ts         snapshots values as tagged data, capped at 4096 objects; stable run keys for calls from hooks and loads
      capture.schema.ts

    collapse/
      collapse.operations.ts        applies fallen crushes whole, widest first; covered goes with a kept one, clashed is refused
      collapse.operations.test.ts
      collapse.schema.ts            the fallen crushes' edits and dedents in, the source and applied, covered, clashed out
      collapse.schema.test.ts       each bound and one past, each refinement and enum value
      (receives the CFG and a rerun(tests, source) callback rather than owning them)

    questions/                      every question kind, each with a stable id
      questions.schema.ts           the id, kind, function and fork or mutant, never a line number, as zod
      questions.schema.test.ts
      questions.operations.ts       builds each id, and checks each test's meta.answers against the open questions
      questions.operations.test.ts

    crush.tables.ts                 drizzle tables for .crush/record.db, holding only what a run alone can know

    record/                         the SQLite record in .crush/record.db, one transaction per file, WAL
      record.operations.ts          rows to write and keep, verdicts to reuse by the hashes of files their reruns read
      record.operations.test.ts
      parts.operations.ts            part comparison and shared evidence types
      path-checks.operations.ts     the same-result and no-split checks over each export's captured calls
      edges/                        every read and write for one area's tables; each list write one multi-row insert per table, pinned by a statement-count test
        record.db.ts                opens record.db (WAL), migrates, rebuilds on a new recordVersion
        plan.db.ts                  the plan: sites, sources, points, switches, crushes, units, instrumented code
        parts.db.ts                 each test file's part: test runs, hits, verdicts and read sequences, written only where it changed, with the stamp that tells a part unchanged
        parts.writer.ts             builds a part's rows
        calls.db.ts                 captured export calls and their steps
        markers.db.ts               which test files are still working in a phase
        passes.db.ts                which judge shards ended each pass, which every shard waits on before the next
        merge.db.ts                 candidates and the merge basis
        holds.db.ts                 recorded holds
        site-verdicts.db.ts         each site's one verdict, its basis and the units it read
        judged-state.db.ts          the state the last clean judge judged, and a record's confirmation of it
        hits.db.ts                  saved hot sides
        parts.edges.ts              removes parts of missing test files
        parts.fs.ts                 checks which test files remain
        record.fs.ts                file operations for opening the record
        verified.db.ts              the joint check's parts
        reach.db.ts                 the whole-project graph
        record.testing.ts           an in-memory record for tests
      (reads and writes the tables in src/crush.tables.ts)

    instrument/                     emits instrumented code from the decisions and sites cfg.ts found
      instrument.operations.ts      fork counters per decision side, a switch per site, and the counters import
      instrument.operations.test.ts
      instrument.schema.ts          the plan: each counter and switch by id, and the source it was built from

    judge/                          judges every mutant inside Vitest, in the worker that ran the tests
      runner.ts                     extends TestRunner: judges each site once over its riders from every test file, loaded natively
      judge.test.ts                 starts the first judge shard's passes in its Vitest worker
      judge.shard-1.test.ts         starts the second shard's passes, beside the first
      judge.shard-2.test.ts         starts the third shard's passes, beside the others
      explore.test.ts               searches saved calls and properties
      report.test.ts                reads saved evidence and annotates questions and current collapse
      stresses.test.ts              prints how many tests each mutator and the crushes drive
      hints.ts                      the hint, skill, don't and next-step lines that end each command
      refusals.ts                   each refusal's text, ending with the command that clears it
      judge.schema.ts               the candidates the verify phase forces together
      counters.ts                   fork counters, switches, the step limit and capture's __x and __b wrappers, imported by file URL
      judge.operations.ts           which tests rerun for a mutant, cheapest first, its catcher and backup, deferral and owed checks, run keys
      task-meta.d.ts                Vitest TaskMeta for answers, justifies, keeps and steps, loaded through the plugin
      edges/
        plugin.ts                   builds one Vitest project per command, plans source and serves its instrumented code
        merge.ts                    builds joint-check candidates and saves holds
        completion.reporter.ts      prints record and judge results and their completion line
        hints.reporter.ts           prints the hint lines after a questions or explore run
        api.ts                      what an outside plugin reads and writes: captured calls, the counters and saved findings
        speed.ts                    records phase intervals and counters for the completion reporter, joining the shards' into one
        vitest.ts                   what the plugin provides to each project
        vitest.schema.ts            the parts of Vitest's runner modules and private worker state the runner reads
        judge.edges.ts              the database callbacks the runner and report call
        judge.fs.ts                 source and refusal marker file operations
        reach.ts                    builds the reach graph in the plan step
        strays.ts                   drops a stray rejection a mutant leaves during reruns
      fixtures/                     small projects the judge integration tests record, each with its own vitest.config.ts and *.check.ts tests
        hooks/, stack/              suite hooks and call stacks under judging
        load-filter/                a module-level filter whose forced callback a test catches only through a fresh load
        removal/                    tests that hold nothing up, a sole catcher and a redundant catcher, which the removal questions sort
        planted/                    planted pairs: failing/ holds one planted defect per file, good/ its clean twin, with cases ported to *.check.ts; copied as written, so left out of fmt, lint and tsc
      (a crush project in the project's vite.config.ts adds these, so vp test --coverage and JUnit stay the project's own)

    parity/                         checks crush against ESLint's code paths and StrykerJS's specs over a corpus, only under --mode parity
      corpus.parity.ts, stryker/stryker.parity.ts and their compare, rules and views

    stresses/                       how many cases each mutator and check drives
      stresses.operations.ts
      edges/stresses.record.ts      reads saved tests and verdicts for the stresses command

    <domains>/
      edges/
        *.*.ts
        *.*.test.ts
      utils/
        *.util.ts
        *.util.test.ts
      *.operations.ts
      *.operations.test.ts
      *.schema.ts
      *.schema.test.ts
    utils/                          ast, lookup, safe, retry, order (work one item at a time), errors (CrushError), faults (one walk's first error, with stand-ins), each with its tests
  src/explore/                      explore: searches generated inputs seeded from the recorded calls
  migrations/main/                generated by drizzle-kit from src/crush.tables.ts, run only on a new record.db
  drizzle.config.ts               points drizzle-kit at src/crush.tables.ts and migrations/main
  vite.config.ts                  lint, format and test config with a project selected by command mode
```

## Commands

Record, judge, questions, explore and stresses each run one Vitest project as a plain `vp test` run, a related run naming its paths through Vitest's own `related` filter. Each ends with hint, skill, don't and next-step lines.

- `vp test` runs plain Vitest. `vp run test:unit` and `vp run test:integration` run their named projects once.
- `vp run record` runs the baseline and saves hits, steps and captured calls. `vp run record:related <paths>` records the test files those paths reach.
- `vp run judge` runs judging, owed work, merge and the joint check. It captures a baseline when the saved baseline is missing or stale. `vp run judge:related <paths>` judges the sites those paths reach, and `vp run judge:redundant`, under `--mode redundant`, also searches each catch's other tests for a second catcher.
- `vp run questions` shows questions from the saved baseline, verdicts and explore findings, and writes the current basis into any justification whose basis reads `refresh`. `vp run questions:related <paths>` limits the report to the sources those paths reach.
- `vp run explore` fuzzes for bugs using recorded inputs and outputs as seeds. `vp run explore:related <paths>` searches exports those paths reach.
- `vp run stresses` prints how many tests each mutator and the crushes drive, from saved evidence only.
- `vp run parity:eslint` and `vp run parity:stryker` check the respective ports.

Delete `.crush/record.db` to reset the record.

## Speed metrics

Record and judge finish with one line showing status and elapsed wall time from Vitest startup. Each line shows new and cached planning separately and reports time in record database writes. Record gives the elapsed baseline test time, counting overlapping files once.

Judge gives the time and test rerun count for judging and the owed pass, with reruns per newly judged site. It also shows merge and verify time, verify reruns, and verdicts reused versus newly judged. The write total adds elapsed write operations across workers and overlaps with the phase timings.

Explore takes `explore: { maxTotalTime, runs }` in the project's `exploreProject` settings. `maxTotalTime` limits total fuzzing time in seconds and `runs` limits the number of target calls. `0` seconds and `-1` runs leave the respective limit open. With both limits set, Explore stops at the first one reached. With neither set, it keeps fuzzing eligible targets until stopped.

Crush's own tasks read those settings from `explore` in the settings object of its `vite.config.ts`. Related runs use the same settings. Explore saves each finding as it is found, so `vp run questions` can show it after Ctrl-C. The time available to search is shared among targets.

## Speed

Measured on copies of corpus projects, single runs on a shared machine unless a range is given; the target is a large code base recording in under 5 s.
Baseline is before the 2026-11-22 speed work; after is the latest measurement on the speed branches.
The record-and-judge rows time the old single command, which recorded and judged a fixed file sample in one run; judging needs no record first, so judge alone will be timed in isolation and replace them.

### Recording

| Metric                                   |      Baseline |         After |
| ---------------------------------------- | ------------: | ------------: |
| full hono, plain Vitest (floor), cold    |      23.728 s |      23.728 s |
| full hono, plain Vitest (floor), warm    |      25.354 s |      25.354 s |
| full hono record, 123 files, cold        |   fails: heap |      78.579 s |
| full hono record, 123 files, warm        |   fails: heap |      89.481 s |
| full hono record, summed db writes, warm |               |      68.023 s |
| hono first saved-graph read              | 358 to 443 ms | 209 to 247 ms |

Hono `676c8f8`, all 123 test files of its main Vitest project with the upstream lockfile, three workers; 5,001 tests pass and 101 skip in every run.
Baseline is main, whose record fails on a worker's heap; after is the record-speed branch, record only.

### Judging

| Metric                                 |          Baseline |            After |
| -------------------------------------- | ----------------: | ---------------: |
| hono sample, record and judge, cold    |           7.327 s |          7.293 s |
| hono sample, record and judge, warm    |           8.586 s |          7.184 s |
| zod sample, record and judge, cold     |           6.132 s |          6.178 s |
| zod sample, record and judge, warm     |           6.356 s |          4.949 s |
| hono URL tests, record and judge, cold |          36.282 s |         33.980 s |
| hono URL tests, record and judge, warm |          27.905 s |         22.829 s |
| hono sample, judge alone, cold         |      not measured |          4.815 s |
| hono sample, judge alone, warm         |      not measured |          4.726 s |
| zod sample, judge alone, cold          |      not measured |          5.068 s |
| zod sample, judge alone, warm          |      not measured |          4.707 s |
| hono judge reach-graph read, 5 reads   |    4.11 to 7.10 s |   0.63 to 1.07 s |
| hono owed computation, 5 runs          | 1,023 to 1,520 ms |     94 to 180 ms |
| hono owed record read, 3 reads         |  1.558 to 2.145 s | 0.288 to 0.489 s |

### Exploring

| Metric               |     Baseline |        After |
| -------------------- | -----------: | -----------: |
| explore, any project | not measured | not measured |

## Release 0.2.0

**Install proven.** 0.1.0 shipped as `release-3` with the integration suite out of the release gate, since it spawns a cold Vitest run per test and took over 8 minutes of CI time. It stays out of `check.yaml` and runs locally before each release; 0.2.0 may try to make it faster, but its speed never blocks a release. It fixes the one test that read the caller's environment, and proves Install in a fresh project from the public repo.

**No wrappers.** Per decision 21, `src/clients/cli/` goes: `judge:related` and `questions:related` become `vp test related <paths>` runs of the judge and questions projects, `judge:redundant` a project option, `stresses` a Vitest project like questions, and crush's own `CRUSH_PARITY_FOLDER` and `CRUSH_EXPLORE_*` settings plugin config in its `vite.config.ts`.

**A question loop a blind agent gets right.** The loop from report to answer is reviewed as temper ran it. For each question kind, an agent with no crush context beyond the report and `SKILL.md` is shown a real question and asked what it would do next. Wherever its action differs from the expected one, the question's wording, the report or `SKILL.md` changes until a fresh blind agent picks the expected action. Each kind keeps its question, expected action and the agent's answer as a case, so a later wording change can be checked the same way.

**Speed against StrykerJS.** As temper's speed page did, crush is timed against StrykerJS 10.1.1 on the same projects, each tool's whole mutation run three times in fresh processes with the fastest counting, and the README shows the times per project with the date, both versions, the machine and how each was measured. As fast-balanced-match does, a separate `crush-bench` repo holds the workloads, `results.json` and a `scripts/chart.ts` that writes `results.svg`, which the README embeds by its raw GitHub URL, so the claim holds only for the versions it names.

**Justifications an author can keep.** A stale justification is reported apart from a new question, naming what moved. A refresh command rewrites the basis of only the ids it is given. The report lists every accepted justification with its reason.

**Explore's way out.** crush exposes each export's captured calls and the plan's fork counters as a public API, and lets another plugin add questions `vp run questions` shows, so explore can move to `crush-fuzz` in 0.3 (decision 24).

**Later, in 0.3.** crush is published to npm and JSR from `release.yaml` as fast-balanced-match is, with a built JavaScript copy for npm, and the README gains its badges and worked examples of a question and each answer. crush-lint and `vitest-perf` return once each is released from its own repo (decision 20), so 0.2.0 waits on no other repository. Isolation also moves to 0.3: a fresh reload per mutant is timed on hono and zod first, then decision 4 is narrowed to reload only where a mutant writes module state, or replaced by a reload per rerun.

**Steps.** Each lands on `main` with its checks clean and tags a release; 0.2.0 is the release where all of the above stand, with `package.json` moved to `0.2.0`.

## Decision log

Distilled on 2026-11-30 from the private decision log, which keeps each decision's evidence, the alternatives it rejected and who decided it. Only what still stands is here; the date is when each was decided.

1. **A Vitest plugin and nothing else (2026-11-20).** crush runs only as a Vitest plugin, through plain `vp test` commands: `record`, `judge`, `questions` and `explore` are each one Vitest project in one run, with no wrapper script, no Node API and no process spawned per file, site or rerun. A plain `vp test` runs the project's tests and records nothing.
2. **Through Vite and Vitest, by their public APIs (2026-11-20, 2026-11-30).** crush learns a project only through Vitest and Vite: answers and justifications from test meta, imports from Vite's resolver, test files from Vitest's list. It uses Vitest's public API wherever one exists, as `vi.resetModules()` between judged files. It reaches past it only where Vitest 5.1 has none: its internal `collectTests` and `startTests`, to load a test file again with a site forced, and the worker's provided context, rewritten for each pass.
3. **Each site judged once (2026-11-29).** Every shard runs every test file's baseline, then judges every count-th site over its riders from all files, cheapest first, stopping at the first catch. Only `judge:redundant` goes on to look for a second catcher, which is what shows a test redundant.
4. **Switches in one loaded tree (2026-11-17, 2026-11-20).** The instrumenter loads one instrumented tree and judges a mutant by flipping its switch, never by reloading modules per mutant. Code a module runs at load is credited to every passing test of its file and judged by loading that test file again with the site forced from the start.
5. **Crushes and collapse decide which branches stand (2026-11-16, 2026-11-20).** A crush removes one side of a decision; collapse applies the crushes no test catches, widest first. A joint check reruns every test file with all of them forced, and collapse applies only what no file dropped; a dropped or clashing crush is held and asks nothing.
6. **One question per open item, with a stable id (2026-11-19, 2026-11-22).** An id is `kind|file|function|occurrence|code`, never a line, with `%` and `|` inside a field percent-encoded. Agents read questions from the report tests' annotations in the terminal, Vitest's UI and JUnit; crush has no MCP or CLI reader and no HTML report.
7. **Answers are tests, justifications their exception (2026-11-20, 2026-11-23).** A question is answered by a test, or by simpler code. `meta.answers` is optional. A question no test can answer takes a justification in `meta.justifies` on its function's `describe`, standing only while its basis holds. A justification or answer whose question is gone is flagged for removal.
8. **A verdict rests on what changes judging (2026-11-19, 2026-11-21, 2026-12-01).** Its basis holds the record version, a hash of the crush sources record and judge reach by import from the plugin, runner, counters and coordinators, the fork plugins, the mutation settings and `steps`, its riders, and every unit their runs entered, each by its own hash. A unit's hash leaves out a describe's literal `justifies` and a test's literal `steps`, `stepsReason` and `answers`, which no verdict reads, so editing them or crush's reporting code stales no justification. A verdict is reused while its basis holds.
9. **The record keeps only what a run alone knows (2026-11-17, 2026-11-19).** All crush state is in `.crush/record.db`, never in JSON files. A change to its schema or judging rules raises `recordVersion` and the record rebuilds; old records get no upgrade path.
10. **Every test states its steps (2026-11-20).** A test states its step count in `meta.steps`, a heavy one with `stepsReason`, and crush asks when none is stated or the count moves.
11. **Every record captures each export's calls (2026-11-20).** A record keeps each source export's arguments, result or throw, and the fork sides it took in order, per test. Instrumentation never changes a program's behaviour, and capture marks a value uncloned rather than store one a replay would change.
12. **Path checks ask on any captured evidence (2026-11-22).** `same-result` and `no-split` ask as soon as the captured calls show it, one call per path or side being enough, and are answered by a test that tells the paths apart, or a justification.
13. **ESLint's code paths and scopes are ported, not imported (2026-11-17).** They are plain functions over crush's one walk of oxc's tree, kept identical to ESLint's by the parity checks. crush reads ES modules only.
14. **Errors are returned values (2026-11-20, 2026-11-24).** crush's functions return `{ data, error }`; `safe` and `safeAsync` bridge code crush doesn't own. A broken invariant stays a panic outside `src/graph/cfg`, and nothing in `src/graph/cfg` throws.
15. **A database layer with batched writes (2026-11-20).** Every read and write sits in an `<area>.db.ts` file, each list write is one multi-row insert per table, and a test holds each write's statement count fixed.
16. **Neither speed nor a type error catches (2026-11-20).** A removal no test fails without is asked about even when it makes tests slower, and a speed-only shortcut takes a justification. A type error never closes a question.
17. **How a change is proven (2026-11-20, 2026-11-21).** A speed-up is kept when it lowers an exact step or tick count with every verdict identical, or when its timings beat the noise. Correctness is judged against a clean reference, each reaching test run alone against the mutant from a fresh load, never against main's output.
18. **Departures need evidence (2026-11-20).** crush keeps a design that has proven itself, and changes it only with evidence.
19. **Keep crush simple (2026-11-22).** A finding that asks for new capability goes on the TODO; a defect gets the smallest fix, refusing or narrowing before adding machinery.
20. **Static checks live in crush-lint, from 0.2 (2026-11-24, 2026-11-30).** Checks that read source alone are an oxlint plugin in its own repo, `crush-lint`; a check that needs run evidence stays in crush. crush 0.1 doesn't depend on it, since crush-lint isn't published yet: its 0.1 is released first, and crush 0.2 takes it as a git submodule. `vitest-perf`, which times crush's own test runs, comes back the same way.
21. **Every command is a plain Vitest run, configured through the plugin (2026-12-01).** crush is a plugin and nothing more: each command is `vp test` or `vitest` on one of its projects, never a script that builds an environment and starts the run. Settings go in the plugin's config in `vite.config.ts`, as a project option such as `judgeProject({ redundant: true })`; the paths a related command reads come from Vitest's own `related` filter, as explore's already do; and nothing in crush reads a `CRUSH_` environment variable. A justification is refreshed by writing `refresh` as its basis, which the next questions run replaces with the current one.
22. **no-split skips loop conditions (2026-11-30).** Any call that loops takes both sides of the loop's test, true while it iterates and false to stop, so both sides giving one result shows nothing, and the question could never be answered. no-split asks of no `while`, `do...while` or `for` test, and of no `for...of` or `for...in` iteration.
23. **Tests drive edges through stand-ins (2026-11-30).** Side effects stay in `edges/` files, which integration tests cover, and a unit test drives the code around them through an injected stand-in, never the real effect, so crush adds nothing of its own for it; explore skips any export whose calls reach an edge. A stale answer needs nothing new either: one naming a question that's gone is flagged for removal, and a justification asks again once its basis moves.
24. **Explore is experimental, and moves out later (2026-11-30).** crush records and judges; explore searches for new inputs, a different job, so it ships in 0.1 marked experimental and later moves to a plugin of its own, `crush-fuzz`, taking crush as a submodule. The move first needs crush to expose what explore reads, each export's captured calls and the plan's fork counters, and a way for another plugin to add questions.
