---
name: crush
description: "Checks TypeScript code with Vitest by removing branches and mutating expressions, then asks which tests, simplifications, or justifications should answer the results. Use when recording a project with crush, reading its report, answering its questions, or exploring a property."
---

Never edit a test's expected result to match a value observed in the record
Copying the result into the assertion lets the same bug pass on the next run

Work out each expected result from the contract and input before running the test
A failed assertion then exposes a disagreement between the contract and the code

Move tests from `Deno.test` or `node:test` to `vite-plus/test` before recording them with crush
Crush runs inside Vitest and needs Vitest test registration to rerun each test against a change

Add crush's projects to `vite.config.ts` as shown in [Consumer setup](references/consumer-setup.md)
The normal project runs the suite, and record mode makes the instrumented projects available to the record tasks

Include the checkout's `src/judge/task-meta.d.ts` in the consumer's TypeScript program when importing the plugin's source
The declaration supplies both the `TaskMeta` fields used by tests and the `ProvidedContext` fields used by the plugin

Run the project's type check before recording
A type error can make a recorded failure look like a behavioral difference

Run `vp run record` from the project root to save the baseline
The baseline supplies captured calls and test results to the later commands

Run `vp run judge` to judge mutations and verify removals together
Judge captures baseline evidence for a test file when its saved baseline is missing or stale

Declare the measured count in `meta.steps` for each eligible passing test with a steady count when step checking is enabled
Step checking defaults to enabled, so questions asks for a count from each eligible passing test, even when it measured zero

Run `vp run record:related <file>` for edited files during the questions loop
The related run reruns tests a change reaches and reuses the untouched files' recorded results

Wait for record or judge to finish before reading its saved results
An interrupted run can leave partial results

Run the `next:` line each command's output ends with as printed, its file included
It names the one step the state the run left calls for, as the README's table shows

Set aside a question that needs the user's intent, noting its id and both readings for the user, and answer the next
One question no file can settle would otherwise stall every question below it

Read the report tests and their annotations from the top, including failures, questions, and their printed answers
One answer can settle questions farther down, and the report shows which tests and changes still need attention

List open questions with `vp run questions`, or use `vp run questions:related <paths>` for the sources those paths reach
Both commands read the saved baseline and verdicts

Resolve a failed baseline before interpreting its mutation results
A failing test cannot show which change broke its behavior

Make a test that fails its rerun with nothing changed pass every run, as by building its fixtures inside its own body
Crush judges each change by rerunning a test in place, so a test that keeps state between runs, as a RuleTester instance refusing a case it has seen, judges nothing

Follow each question's printed answers, choosing a test for required behavior or simpler code when that behavior can go
A blanket yes-or-no convention would reverse the meaning of questions such as whether to remove a crush site

Follow `src/questions/questions.operations.ts` for the question kinds and answer rules
The wording and evidence checks there determine what each answer must demonstrate

Declare the exact printed question id in `meta.answers` on every test written to supply site or graph evidence, as one string or a list of ids when the test answers several
Crush checks that the named test reaches the code or catches the change the question asks about

Rewrite older question ids with raw `|` inside a field by escaping it as `%7C`, and escape a raw `%` as `%25` before escaping pipes
In records at the current `recordVersion` in `src/record/edges/record.db.ts`, raw `|` separates fields and the percent-encoded forms represent characters inside them

Keep a site or graph answer's `meta.answers` id while crush still builds the underlying question
The validator accepts evidence for closed site and graph questions, but rejects ids whose underlying questions disappeared

Answer steps and test-retention questions with their dedicated metadata fields
Step counts use `meta.steps` and heavy counts can include `meta.stepsReason`, while retaining a redundant test uses `meta.keeps`

Answer `reach`, `side`, and `call` with a test whose input reaches the code, takes the side, or enters the function the question names
An input that returns before the questioned code leaves the report without the evidence it asks for

Search for an input that tells the code apart before answering `no`, reading the conditions of every dependency whose result the code combines
Code that joins two results, as a library's estimate with its answer, looks redundant until an input makes them disagree

Answer `crush`, `tell`, and `matter` with an assertion that passes on the required behavior and fails on the questioned change
Executing the code without distinguishing its result leaves the changed behavior free to pass

Answer `behavior` by choosing an input that reaches the printed outcome site and asserting what the function should return or throw
The question asks "What should ... give at ...?", leaving the input for the test to choose

Answer `unused` by removing dead code or reaching it from a real entry or test
A source file outside the entry and test graph can otherwise remain unused without a runtime check

Answer `unexport` by dropping the export or importing it where it is needed
An export used only within its own file exposes an interface with no caller

Answer `untested` by testing the exported pattern directly or dropping its export
A pattern exported for tests has no reason to stay public when no test reads it

Answer `testonly` by removing the code and the tests that only reach it or by naming its real entry in the Crush project options
Another test cannot establish a production entry point

Remove a test the report finds redundant unless it pins an independent requirement, which belongs in `meta.keeps` as a reason
A redundant test adds work to each judgment, while an independent requirement can matter even when no checked change needs it

Write answering tests by hand beside the module that decides the behavior
A generated test or a distant scenario can obscure which input and assertion distinguish the change

Keep answering tests on values, with side effects in thin `edges/` modules covered by the project's integration tests
Disk, process, network, database, and clock work repeats under mutation and can make the verdict depend on external state

Keep worked examples from outside sources in the project's own example tests
An external example can pin an independent requirement even when the record finds it redundant as mutation evidence

Prove a regression with a failing test against the buggy code before fixing it
A test that passes either way pins nothing about the fix

Test a refusal when a reachable input violates the function's contract
A silent wrong result leaves callers without a reliable boundary

Restructure away code no input can reach before justifying it
Looping over a map's entries, for example, removes a needless lookup and its missing-value fork

Parse loose values at the boundary where they enter
Downstream `??`, `?.`, and `typeof` checks can otherwise leave forks that no valid input takes

Read an index known to exist through iteration, a non-empty type, or a shared checked lookup with a test
Repeated optional access or fallback values add unreachable forks for the same invariant

Justify a question only when no test can answer it and the code must stay
A reason written for convenience hides behavior a test or simpler code could settle

Justify a branch only the environment decides, such as one on `process.platform` or the runtime's version, never overwriting a global to reach it
A replaced global leaks into every later test sharing the process, and deleting the branch breaks the environment that takes it

Write each justification in `meta.justifies` on the function's `describe` in its test file, as shown in [Consumer setup](references/consumer-setup.md)
Crush reads reasons for keeping code only from that metadata, so a reason written anywhere else answers nothing

Read the remaining justifications before closing a review
A narrowing justification can conceal an invariant the source could express directly

Remove a justification when its question disappears
The report treats a reason attached to a closed question as an invalid justification

Reread a stale justification's reason against the current code before setting its basis to `refresh`
The basis moves when the code or the tests it rests on change, so a refresh set unread keeps a reason that may no longer hold

Investigate a changed fork-test count before updating `meta.steps`
Accepting a changed count without investigation can hide extra work or work that moved into an uninstrumented file

Investigate an unsteady count in the test's setup and shared state
Leaving an unsteady count unstated avoids claiming a false count, but the open steps question still fails the final report while step checking is enabled

Explain a necessary heavy test with `meta.stepsReason` beside its stated `meta.steps`
An explanation applies to that count, and the heavy-test question in `src/questions/questions.operations.ts` asks again when its work changes

Compare the same test's measured work before and after a speed-up
The report's hottest sides and slowest tests point to work worth investigating, but a faster path can drop behavior unless an assertion pins it

Repeat the related record after answering a batch of questions
The report checks whether the answers supplied evidence and whether the edits opened new questions

Use a full run when checking the entire project
A related run keeps untouched results. Delete `.crush/record.db` when the check needs an empty record.

Finish the record loop with passing report tests and no open questions, invalid answers, invalid justifications, failing baselines, or tests failing their rerun
The project report checks those items together, while coverage and mutation figures alone miss failures

Declare an explore property through `meta.explores` on a Vitest test when the installed crush revision supports explore, naming the exported property function in that test module
Explore uses the name to call the property with inputs generated from recorded calls

Run `vp run explore` after a record, when the installed crush revision supports explore and the project defines the task
Explore searches from whatever the record holds, and its findings come back as more questions

Set `explore: { maxTotalTime, runs }` in `exploreProject` to bound Explore by seconds or target calls
The defaults are `0` seconds and `-1` runs, leaving both limits open. When both are set, the first one reached ends the run

In crush's own checkout set `explore.maxTotalTime` or `explore.runs` in the settings of its `vite.config.ts` before `vp run explore` or `vp run explore:related`
Those tasks read the limits from the config, as a consumer's `exploreProject` settings set them

Stop an unbounded run with Ctrl-C and read saved findings with `vp run questions`
Explore saves each finding as it is found, so Questions can show those already found when the run stops

Reproduce an explore finding with a regression test before recording again
The finding supplies an input that breaks the property, and the regression test keeps that input checked on later runs

Remove an explore finding's id from `meta.answers` once the finding closes
Crush refuses a closed explore id because only open explore findings enter answer validation

Keep the worktree's `.crush/record.db` between runs
Related runs reuse its evidence, and `vp run record` automatically rebuilds it when the version in `src/record/edges/record.db.ts` changes
