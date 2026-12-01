import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { walk } from '../../utils/ast.ts'
import { parsedOf } from '../../utils/ast.testing.ts'

const src = join(import.meta.dirname, '../..')

// Every value the cfg may take from outside its folder, so a new one is chosen rather than slipped in.
const allowed: ReadonlySet<string> = new Set([
  'decisions/decisions.ts decisionCollector',
  'decisions/decisions.ts ownerAt',
  'graph/walk/walk.ts walkFile',
  'mutators/mutators.ts partsAt',
  'oxc-parser visitorKeys',
  'utils/ast.ts holdsRuntime',
  'utils/ast.ts locate',
  'utils/ast.ts visitorOf',
  'utils/ast.ts walk',
  'utils/errors.ts failed',
  'utils/faults.ts heldOr',
  'utils/faults.ts noFaults',
])

// Each throw a source makes, however its line is commented, and each value it takes from outside the cfg that is not allowed.
const throwsIn = (path: string, source: string): string[] => {
  const { program } = parsedOf(source, path)
  const found: string[] = []
  const moduleAt = (specifier: string): string => (specifier.startsWith('.') ? relative(src, join(src, dirname(path), specifier)) : specifier)
  const take = (specifier: string, name: string): void => {
    const taken = moduleAt(specifier)
    const isOwn = taken.startsWith('graph/cfg/') && !taken.endsWith('.test.ts')
    if (!isOwn && !allowed.has(`${taken} ${name}`)) found.push(`${taken} ${name}`)
  }
  walk(program, ({ node }) => {
    if (node.type === 'ThrowStatement') found.push('throw')
    if (node.type === 'ImportExpression') found.push('import()')
  })
  for (const item of program.body) {
    if (item.type === 'TSImportEqualsDeclaration') found.push('import =')
    if (item.type === 'ExportAllDeclaration' && item.exportKind === 'value') take(item.source.value, '*')
    if (item.type === 'ExportNamedDeclaration' && item.source && item.exportKind === 'value') {
      for (const { local, exportKind } of item.specifiers) if (exportKind === 'value') take(item.source.value, local.type === 'Literal' ? local.value : local.name)
    }
    if (item.type !== 'ImportDeclaration' || item.importKind === 'type') continue
    if (!item.specifiers.length) take(item.source.value, '')
    for (const specifier of item.specifiers) {
      if (specifier.type !== 'ImportSpecifier') take(item.source.value, '*')
      else if (specifier.importKind !== 'type') take(item.source.value, specifier.imported.type === 'Literal' ? specifier.imported.value : specifier.imported.name)
    }
  }

  return found
}

describe('All Cfg Throw Tests', () => {
  it('finds a throw under any comment, and a value taken from outside under any form', { meta: { steps: 672 } }, () => {
    const planted = [
      '/* oxlint-disable */ throw e',
      'throw e // oxlint-disable-line',
      "import { itemAt as at } from '../../utils/ast.ts'",
      "import { 'itemAt' as at } from '../../utils/ast.ts'",
      "import * as ast from '../../utils/ast.ts'",
      "import assert from 'node:assert'",
      "await import('../../utils/ast.ts')",
      "export { itemAt } from '../../utils/ast.ts'",
      "export * from '../../decisions/decide.ts'",
      "import l = require('../../utils/lookup.ts')",
      "import '../../utils/lookup.ts'",
      "import { fail } from './paths.test.ts'",
    ]
    expect(planted.map((source) => throwsIn('graph/cfg/planted.ts', source))).toEqual([
      ['throw'],
      ['throw'],
      ['utils/ast.ts itemAt'],
      ['utils/ast.ts itemAt'],
      ['utils/ast.ts *'],
      ['node:assert *'],
      ['import()'],
      ['utils/ast.ts itemAt'],
      ['decisions/decide.ts *'],
      ['import ='],
      ['utils/lookup.ts '],
      ['graph/cfg/paths.test.ts fail'],
    ])
  })

  it('passes a type taken from anywhere, a value allowed, and any value of the cfg itself', { meta: { steps: 409 } }, () => {
    const source = "import type { Cfg } from '../../a.ts'; import { type B, walk } from '../../utils/ast.ts'; import { pathsOf } from './paths.ts'; export type { C } from '../../c.ts'"
    expect(throwsIn('graph/cfg/planted.ts', source)).toEqual([])
  })

  it('no source of the cfg throws or takes a value that may, since it returns its errors', { meta: { steps: 180551 } }, () => {
    const sources = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' }).filter((name) => /\.[cm]?ts$/.test(name) && !name.endsWith('.test.ts'))
    const found = sources.flatMap((name) => throwsIn(join('graph/cfg', name), readFileSync(join(import.meta.dirname, name), 'utf8')).map((what) => `${name}: ${what}`))
    expect(found).toEqual([])
  })
})
