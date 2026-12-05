import { describe, expect, it } from 'vite-plus/test'
import { normalized, querySuffixPattern, resolverOf, scriptExtensionPattern } from './resolve.operations.ts'

const resolve = resolverOf(new Set(['src/a.ts', 'src/lib/index.ts', 'src/m.mts']))

describe(
  'normalized',
  {
    meta: {
      justifies: [
        {
          id: 'same-result|src/graph/symbols/resolve.operations.ts|normalized|0|part',
          basis: '36470fa7f3cf77806aee0733c0b18425293ac3cdf1ec2056a68f75eecafe41c3',
          reason: 'an empty folder and a `.` folder both leave the path as it was, so paths through either read the same as paths through neither',
        },
        {
          id: "same-result|src/graph/symbols/resolve.operations.ts|normalized|0|part === '..'",
          basis: '644b3266961941eaad8e6b7043a116ba6879e2511e588e4808dcb76d5ba0b310',
          reason: 'a folder of `..` drops the folder before it, so paths that climb and come back read the same as paths that never left',
        },
        {
          id: "same-result|src/graph/symbols/resolve.operations.ts|normalized|0|part !== '.'",
          basis: '8f677204f5861b886593554a53edcddd5b4d25b2b1e48a5171dc77add753a8df',
          reason: 'an empty folder and a `.` folder both leave the path as it was, so paths through either read the same as paths through neither',
        },
      ],
    },
  },
  () => {
    it('works out `.` and `..` folders', { meta: { steps: 28 } }, () => {
      expect(normalized('src/lib/./../a.ts')).toBe('src/a.ts')
    })

    it('drops empty folders and a leading slash', { meta: { steps: 112 } }, () => {
      expect([normalized('./a//b/../c'), normalized('/x'), normalized('a/./b'), normalized('a/../b'), normalized('a//b'), normalized('a/..')]).toEqual(['a/c', 'x', 'a/b', 'b', 'a/b', ''])
    })

    it('refuses a path that climbs out of the root', { meta: { steps: 14 } }, () => {
      expect(normalized('src/../../a.ts')).toBeNull()
    })
  },
)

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
