import { describe, expect, it } from 'vite-plus/test'
import { normalized, querySuffixPattern, resolverOf, scriptExtensionPattern } from './resolve.operations.ts'

const resolve = resolverOf(new Set(['src/a.ts', 'src/lib/index.ts', 'src/m.mts']))

describe('normalized', () => {
  it('works out `.` and `..` folders', { meta: { steps: 28 } }, () => {
    expect(normalized('src/lib/./../a.ts')).toBe('src/a.ts')
  })

  it('drops empty folders and a leading slash', { meta: { steps: 112 } }, () => {
    expect([normalized('./a//b/../c'), normalized('/x'), normalized('a/./b'), normalized('a/../b'), normalized('a//b'), normalized('a/..')]).toEqual(['a/c', 'x', 'a/b', 'b', 'a/b', ''])
  })

  it('refuses a path that climbs out of the root', { meta: { steps: 14 } }, () => {
    expect(normalized('src/../../a.ts')).toBeNull()
  })
})

describe('scriptExtensionPattern', () => {
  it('matches a JavaScript extension of any flavour and nothing else', { meta: { steps: 0 } }, () => {
    expect(['a.js', 'a.jsx', 'a.mjs', 'a.json', 'a.ts'].map((path) => scriptExtensionPattern.test(path))).toEqual([true, true, true, false, false])
  })
})

describe('querySuffixPattern', () => {
  it('matches a query or hash after the path, never a package import', { meta: { steps: 0 } }, () => {
    expect(['./a.ts?raw', './a.ts#x', './a.ts', '#a'].map((path) => path.replace(querySuffixPattern, ''))).toEqual(['./a.ts', './a.ts', './a.ts', '#a'])
  })
})

describe('resolverOf', () => {
  it('resolves a relative specifier with its extension, without one, by a JavaScript name, as a folder index, or with a query', { meta: { steps: 157 } }, () => {
    expect([resolve('src/b.ts', './a.ts'), resolve('src/b.ts', './a'), resolve('src/b.ts', './a.js'), resolve('src/b.ts', './m.mjs'), resolve('src/b.ts', './lib'), resolve('src/b.ts', './a.ts?raw')]).toEqual([
      'src/a.ts',
      'src/a.ts',
      'src/a.ts',
      'src/m.mts',
      'src/lib/index.ts',
      'src/a.ts',
    ])
  })

  it('leaves package, missing, and out-of-root imports unresolved, a package named like a file of the project included', { meta: { steps: 50 } }, () => {
    expect([resolverOf(new Set(['zod.ts']))('a.ts', 'zod'), resolve('src/b.ts', 'zod'), resolve('src/b.ts', '#missing'), resolve('src/b.ts', './missing'), resolve('src/b.ts', '../../a.ts')]).toEqual([null, null, null, null, null])
  })
})
