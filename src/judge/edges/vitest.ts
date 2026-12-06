import { extname, join } from 'node:path'

// The keys the command projects provide, which Vitest hands their workers alone, so no process a test spawns inherits them.
// The project's `vite-plus/test`, the copy its tests register with.
export const vitestProvideKey = 'crushVitest'

// The pass a judging project runs: judging every site, the owed pass, or the joint check.
export const phaseProvideKey = 'crushPhase'

// What every verdict rests on beside its riders and reads: the record version, crush's own code and the project's settings, fork plugins included.
export const rulesProvideKey = 'crushRules'

// The project root, which the merge and the report read the record under.
export const rootProvideKey = 'crushRoot'

// Which tests the report may ask to remove.
export const removableTestsProvideKey = 'crushRemovableTests'

// Whether the report asks each test's step questions.
export const stepsProvideKey = 'crushSteps'
export const recordTestFilesProvideKey = 'crushRecordTestFiles'

export const explorePathsProvideKey = 'crushExplorePaths'
export const exploreLimitsProvideKey = 'crushExploreLimits'

export const exploreSeedProvideKey = 'crushExploreSeed'

// The meta key a plugin's tests declare, whose files the runner loads for its coordinator, or null for explore's own run.
export const pluginMetaKeyProvideKey = 'crushPluginMetaKey'

export const judgeFilesProvideKey = 'crushJudgeFiles'

export const judgeRelatedProvideKey = 'crushJudgeRelated'

// The paths a related questions run names, from Vitest's own `related` filter, whose reach the report shows alone.
export const questionsRelatedProvideKey = 'crushQuestionsRelated'

// Whether the judge searches each caught site's other tests for a second catcher, which finds the redundant tests and only `judge:redundant` does.
export const judgeRedundantProvideKey = 'crushJudgeRedundant'

// How many of the judge command's coordinators judge, as many as run at once, since a shard waits for every other at the end of each pass.
export const judgeShardsProvideKey = 'crushJudgeShards'

// The extension crush's own files carry where it runs, `.ts` from its source or `.js` once built, so every file it hands Vitest by name exists.
export const ownExtension = extname(import.meta.filename)

// The judge command's coordinator test files, one for each shard, each judging its share of the project's test files beside the others.
export const judgeCoordinators = ['judge', 'judge.shard-1', 'judge.shard-2'].map((name) => `${name}.test${ownExtension}`)

// Where crush keeps its working files and record, beside the project's own files.
export const crushFolderOf = (root: string): string => join(root, '.crush')

// The record every phase reads and writes, in crush's folder.
export const recordPathOf = (root: string): string => join(crushFolderOf(root), 'record.db')

// The marker a refused run leaves in crush's folder, which stops `record` before a phase reads parts that run never wrote.
export const refusedMarkerOf = (folder: string): string => join(folder, 'refused')
