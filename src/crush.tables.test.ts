import { is } from 'drizzle-orm'
import { getTableConfig, SQLiteDialect, SQLiteTable } from 'drizzle-orm/sqlite-core'
import { describe, expect, it } from 'vite-plus/test'
import * as tables from './crush.tables.ts'
import { kinds } from './decisions/kinds.ts'
import { memoryPath, openRecord } from './record/edges/record.db.ts'
import { safe } from './utils/safe.ts'

// Every word SQLite reserves or treats as a keyword, from https://www.sqlite.org/lang_keywords.html, with the type names a column could be mistaken for.
const sqlKeywords = new Set([
  'abort',
  'action',
  'add',
  'after',
  'all',
  'alter',
  'always',
  'analyze',
  'and',
  'as',
  'asc',
  'attach',
  'autoincrement',
  'before',
  'begin',
  'between',
  'by',
  'cascade',
  'case',
  'cast',
  'check',
  'collate',
  'column',
  'commit',
  'conflict',
  'constraint',
  'create',
  'cross',
  'current',
  'current_date',
  'current_time',
  'current_timestamp',
  'database',
  'default',
  'deferrable',
  'deferred',
  'delete',
  'desc',
  'detach',
  'distinct',
  'do',
  'drop',
  'each',
  'else',
  'end',
  'escape',
  'except',
  'exclude',
  'exclusive',
  'exists',
  'explain',
  'fail',
  'filter',
  'first',
  'following',
  'for',
  'foreign',
  'from',
  'full',
  'generated',
  'glob',
  'group',
  'groups',
  'having',
  'if',
  'ignore',
  'immediate',
  'in',
  'index',
  'indexed',
  'initially',
  'inner',
  'insert',
  'instead',
  'intersect',
  'into',
  'is',
  'isnull',
  'join',
  'key',
  'last',
  'left',
  'like',
  'limit',
  'match',
  'materialized',
  'natural',
  'no',
  'not',
  'nothing',
  'notnull',
  'null',
  'nulls',
  'of',
  'offset',
  'on',
  'or',
  'order',
  'others',
  'outer',
  'over',
  'partition',
  'plan',
  'pragma',
  'preceding',
  'primary',
  'query',
  'raise',
  'range',
  'recursive',
  'references',
  'regexp',
  'reindex',
  'release',
  'rename',
  'replace',
  'restrict',
  'returning',
  'right',
  'rollback',
  'row',
  'rows',
  'savepoint',
  'select',
  'set',
  'table',
  'temp',
  'temporary',
  'then',
  'ties',
  'to',
  'transaction',
  'trigger',
  'unbounded',
  'union',
  'unique',
  'update',
  'using',
  'vacuum',
  'values',
  'view',
  'virtual',
  'when',
  'where',
  'window',
  'with',
  'without',
  'text',
  'integer',
  'real',
  'blob',
  'numeric',
])

const all = Object.values(tables).flatMap((value) => (is(value, SQLiteTable) ? [value] : []))

describe('crush tables', () => {
  it('names no table or column with an SQL keyword, so no statement needs it quoted', { meta: { steps: 0 } }, () => {
    const named = all.flatMap((table) => [getTableConfig(table).name, ...getTableConfig(table).columns.map(({ name }) => name)])
    expect(named.filter((name) => sqlKeywords.has(name))).toEqual([])
  })

  it('names each check and index by its table and columns', { meta: { steps: 0 } }, () => {
    const misnamed = all.flatMap((table) => {
      const { name, checks, indexes } = getTableConfig(table)
      return [...checks.map((each) => each.name), ...indexes.map(({ config }) => config.name)].filter((each) => !each.startsWith(`${name}_`) || !['_check', '_idx', '_unique'].some((suffix) => each.endsWith(suffix)))
    })
    expect(misnamed).toEqual([])
  })

  it('keeps each natural key unique', { meta: { steps: 0 } }, () => {
    const uniques = all.flatMap((table) => {
      const { name, indexes, columns } = getTableConfig(table)
      return [...indexes.filter(({ config }) => config.unique).map(({ config }) => config.name), ...columns.filter(({ isUnique }) => isUnique).map((column) => `${name}.${column.name}`)]
    })
    expect(uniques.toSorted()).toEqual(
      [
        'candidates_site_unique',
        'export_calls_test_file_position_unique',
        'plan_crushes_site_unique',
        'plan_points_source_counter_unique',
        'plan_switches_site_unique',
        'sites.site_key',
        'sources.path',
        'test_files.path',
        'test_runs.test_key',
      ].toSorted(),
    )
  })

  it('checks every enum-like column against its shared array', { meta: { steps: 0 } }, () => {
    const checked = all.flatMap((table) => getTableConfig(table).checks.map(({ name }) => name))
    expect(checked.toSorted()).toEqual(
      [
        'candidates_forced_check',
        'explore_findings_kind_check',
        'export_call_steps_side_check',
        'export_calls_outcome_check',
        'hits_side_check',
        'passes_ended_pass_check',
        'plan_crushes_crush_check',
        'plan_crushes_forced_check',
        'plan_crushes_side_check',
        'plan_points_kind_check',
        'plan_switches_mutator_check',
        'reach_nodes_ask_check',
        'reach_nodes_kind_check',
        'side_passes_side_check',
        'site_verdicts_status_check',
        'verdicts_status_check',
      ].toSorted(),
    )
  })

  it("lists each enum column's values, quoted, in its check", { meta: { steps: 0 } }, () => {
    const dialect = new SQLiteDialect()
    const checked = [tables.hits, tables.verdicts, tables.sidePasses].flatMap((table) => getTableConfig(table).checks.map(({ value }) => dialect.sqlToQuery(value).sql))
    expect(checked).toEqual([
      "\"hits\".\"side\" in ('true', 'false', 'repeat', 'case', 'default', 'absent', 'present', 'reached')",
      "\"verdicts\".\"status\" in ('caught', 'survived', 'unjudged', 'unreached')",
      '"side_passes"."side" in (\'true\', \'false\')',
    ])
  })

  it('checks a plan point against every decision kind', { meta: { steps: 0 } }, () => {
    const [point] = getTableConfig(tables.planPoints).checks.map(({ value }) => new SQLiteDialect().sqlToQuery(value).sql)
    expect(point).toBe(`"plan_points"."kind" in (${kinds.map(({ kind }) => `'${kind}'`).join(', ')})`)
  })

  it('refuses a value outside each enum column, naming its check', { meta: { steps: 3 } }, () => {
    const db = openRecord(memoryPath)
    db.insert(tables.sites).values({ id: 1, siteKey: 's' }).run()
    db.insert(tables.testFiles).values({ id: 1, path: 'a.test.ts', hash: 'h', reused: 0 }).run()
    db.insert(tables.testRuns).values({ id: 1, testFile: 1, testKey: 't', passed: true, failure: null, steps: 0, ticks: 0, ns: 0, answers: null, keeps: null, rerunFailed: false, isSteady: true }).run()
    const refusals = [
      (): unknown => {
        return db
          .insert(tables.hits)
          .values({ site: 1, side: 'other' as never, test: 1 })
          .run()
      },
      (): unknown => {
        return db
          .insert(tables.verdicts)
          .values({ testFile: 1, site: 1, status: 'other' as never, catcher: null, backup: null, reruns: 0, basisHash: 'b', readGeneration: 1, readCount: 0, isReused: false })
          .run()
      },
      (): unknown => {
        return db
          .insert(tables.sidePasses)
          .values({ testFile: 1, site: 1, side: 'repeat' as never, passes: 1 })
          .run()
      },
    ].map((insert) => {
      const { error } = safe(insert)
      return error instanceof Error && error.cause instanceof Error ? error.cause.message : ''
    })
    expect(refusals).toEqual(['CHECK constraint failed: hits_side_check', 'CHECK constraint failed: verdicts_status_check', 'CHECK constraint failed: side_passes_side_check'])
  })

  it('keys hits by test, site and side, and verdicts by test file and site', { meta: { steps: 0 } }, () => {
    const keysOf = (table: SQLiteTable): string[][] => getTableConfig(table).primaryKeys.map((key) => key.columns.map(({ name }) => name))
    expect([keysOf(tables.hits), keysOf(tables.verdicts)]).toEqual([[['test', 'site', 'side']], [['test_file', 'site']]])
  })
})
