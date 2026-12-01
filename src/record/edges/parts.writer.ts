import { pointKeyOf } from '../../judge/judge.operations.ts'
import { setJudged } from './parts.db.ts'
import { openCurrentRecord } from './record.db.ts'

// One process standing in for a test file's worker: it writes its own judged part, over and over, to a record another process made and planned.
const [path, file] = process.argv.slice(2)
if (!path || !file) {
  console.error('usage: parts.writer.ts <record> <file>')
  process.exit(1)
}

const { data: opened, error } = openCurrentRecord(path)
if (error) {
  console.error(error.message)
  process.exit(1)
}

using record = opened
const tests = Array.from({ length: 200 }, (_, at) => ({ key: `${file}::t${at}`, passed: true, failure: null, steps: at, ticks: at, ns: at, answers: null, keeps: null, statedSteps: null, stepsReason: null, isSteady: true }))
const siteKey = pointKeyOf('a.ts', 'd')
const hits = tests.map(({ key }) => ({ siteKey, side: 'true' as const, testKey: key }))
const verdicts = [{ key: 's', status: 'caught' as const, catcher: `${file}::t0`, backup: null, reruns: 1, basis: 'b', reads: { generation: 1, count: 0 }, isReused: false, deferred: null, answered: [] }]
const part = { file, tests, hits, entered: [], verdicts, reads: [], rerunFailing: [], passes: [], outside: [], changed: [], assignees: [], sequence: { generation: 1, units: [] }, failure: null, properties: [] }
for (let round = 0; round < 20; round += 1) setJudged(record, { ...part, hash: String(round), reused: round })
