import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { corpusFilesOf } from './corpus.fs.ts'

describe('All Corpus Tests', () => {
  it('keeps scanning when a symlink points at a missing file', () => {
    const folder = mkdtempSync(join(tmpdir(), 'crush-corpus-'))
    const source = join(folder, 'a.ts')
    try {
      writeFileSync(source, '')
      symlinkSync(join(folder, 'missing.ts'), join(folder, 'dangling.ts'))

      const found = corpusFilesOf(folder)

      expect(found).toEqual([source])
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  it('a folder linked back into its own parent is walked once', () => {
    // Arrange
    const folder = mkdtempSync(join(tmpdir(), 'crush-corpus-'))
    mkdirSync(join(folder, 'src'))
    writeFileSync(join(folder, 'src', 'a.ts'), '')
    symlinkSync(folder, join(folder, 'src', 'loop'))

    // Act
    const found = corpusFilesOf(folder)

    // Assert
    expect(found).toEqual([join(folder, 'src', 'a.ts')])
  })
})
