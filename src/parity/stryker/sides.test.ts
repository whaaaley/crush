import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, describe, expect, it } from 'vite-plus/test'
import { portsIn } from './edges/ports.ts'
import { explain } from './intended.ts'
import { editOf } from './normalize.ts'
import { corpusImportResolverOf, crushMutants, scanOf, sitesOf, spanFits } from './sides.ts'

const ports = await portsIn(join(import.meta.dirname, '../..'))

describe('corpusImportResolverOf', () => {
  it('resolves an import to a corpus file, and to nothing where no corpus file matches', { meta: { steps: 44 } }, () => {
    const resolve = corpusImportResolverOf(join('/corpus'), [join('/corpus', 'f.ts')])
    expect([resolve(join('/corpus', 'a.ts'), './f'), resolve(join('/corpus', 'a.ts'), './g')]).toEqual([join('/corpus', 'f.ts'), null])
  })
})

describe('scanOf', () => {
  it('follows an extensionless import to its TypeScript source', { meta: { steps: 981 } }, () => {
    const folder = mkdtempSync(join(tmpdir(), 'crush-sides-'))
    const imported = join(folder, 'f.ts')
    try {
      writeFileSync(imported, 'export const f = () => 1')
      const { data: scan } = scanOf({ source: "import { f } from './f'", path: join(folder, 'a.ts'), ports, resolveImport: corpusImportResolverOf(folder, [imported]) })
      expect(scan?.around.project.has(imported)).toBe(true)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  it('follows a JavaScript re-export to its TypeScript source', { meta: { steps: 988 } }, () => {
    const folder = mkdtempSync(join(tmpdir(), 'crush-sides-'))
    const imported = join(folder, 'f.ts')
    try {
      writeFileSync(imported, 'export const f = () => 1')
      const { data: scan } = scanOf({ source: "export { f } from './f.js'", path: join(folder, 'a.ts'), ports, resolveImport: corpusImportResolverOf(folder, [imported]) })
      expect(scan?.around.project.has(imported)).toBe(true)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  it('reads an imported file as it is now, after a scan before read it with other text', { meta: { steps: 1965 } }, () => {
    // Arrange
    const folder = mkdtempSync(join(tmpdir(), 'crush-sides-'))
    const path = join(folder, 'a.ts')
    const imported = join(folder, 'b.ts')
    const resolveImport = corpusImportResolverOf(folder, [imported])
    writeFileSync(imported, 'export const b = 1\n')
    expect(scanOf({ source: "import { b } from './b.ts'\n", path, ports, resolveImport }).error).toBeNull()
    writeFileSync(imported, 'export const b = 1\nexport const c = 2\n')

    // Act
    const program = scanOf({ source: "import { b } from './b.ts'\n", path, ports, resolveImport }).data?.around.project.get(imported)
    rmSync(folder, { recursive: true, force: true })

    // Assert
    expect(program?.body.length).toBe(2)
  })

  it('resolves imports against the file inventory captured for the scan', { meta: { steps: 1944 } }, () => {
    // Arrange
    const folder = mkdtempSync(join(tmpdir(), 'crush-sides-'))
    const path = join(folder, 'a.ts')
    const imported = join(folder, 'b.ts')
    const resolveImport = corpusImportResolverOf(folder, [path])
    expect(scanOf({ source: "import { b } from './b'\n", path, ports, resolveImport }).error).toBeNull()
    writeFileSync(imported, 'export const b = 1\n')

    // Act
    const { data: scan, error } = scanOf({ source: "import { b } from './b'\n", path, ports, resolveImport })
    assert(scan, error?.message)
    const { project } = scan.around
    rmSync(folder, { recursive: true, force: true })

    // Assert
    expect([...project.keys()]).toEqual([path])
  })
})

describe('spanFits', () => {
  it("fits a crush span equal to StrykerJS's, or the optional chain crush widens it to, and no other", { meta: { steps: 3075 } }, () => {
    // Arrange
    const source = 'const f = (o) => { i++; return o?.a.trim() }\n'
    const { data: scan, error } = scanOf({ source, path: 'a.ts', ports, resolveImport: () => null })
    assert(scan, error?.message)
    const at = (text: string): { start: number; end: number } => ({ start: source.indexOf(text), end: source.indexOf(text) + text.length })
    const mutant = (text: string): { mutator: string; start: number; end: number; replacement: string } => ({ mutator: 'M', ...at(text), replacement: '' })

    // Act
    const fits = [spanFits(scan, mutant('i++'), mutant('i++')), spanFits(scan, mutant('i++'), mutant('i++;')), spanFits(scan, mutant('o?.a.trim()'), mutant('o?.a.trim()')), spanFits(scan, mutant('o?.a'), mutant('o?.a.trim()'))]

    // Assert
    expect(fits).toEqual([true, false, true, true])
  })
})

describe('sitesOf', () => {
  it('reads a mutant no node spans by the innermost node holding it, so a case emptied under `as` is the intended runtime-type difference', { meta: { steps: 4021 } }, () => {
    // Arrange
    const source = 'const v = (function (x) { switch (x) { case 1: f() } }) as V\n'
    const { data: scan, error } = scanOf({ source, path: 'a.ts', ports, resolveImport: () => null })
    assert(scan, error?.message)
    const emptied = crushMutants(scan).find((mutant) => mutant.mutator === 'ConditionalExpression')
    assert(emptied, 'no case removal')

    // Act
    const [site] = sitesOf(scan, [{ edit: editOf(source, emptied), side: 'crush' }])
    assert(site, 'no site')

    // Assert
    expect([site.contexts.map(({ node }) => node.type), explain(site)?.name]).toEqual([['SwitchCase'], 'runtime-type-expression'])
  })

  it('explains a string mutant inside a decorator as the decorator difference, and the same string outside one as none', { meta: { steps: 4808 } }, () => {
    const explained = (source: string): string | null => {
      const { data: scan, error } = scanOf({ source, path: 'a.ts', ports, resolveImport: () => null })
      assert(scan, error?.message)
      const changed = crushMutants(scan).find((mutant) => mutant.mutator === 'StringLiteral')
      assert(changed, 'no string mutant')
      const [site] = sitesOf(scan, [{ edit: editOf(source, changed), side: 'crush' }])
      assert(site, 'no site')
      return explain(site)?.name ?? null
    }
    expect([explained("const f = () => {\n  @dec('a')\n  class C {}\n}\n"), explained("const f = () => dec('a')\n")]).toEqual(['decorator', null])
  })
})
