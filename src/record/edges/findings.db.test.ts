import { describe, expect, it } from 'vite-plus/test'
import { getFindings, setFindings } from './findings.db.ts'
import { memoryPath, openRecord } from './record.db.ts'

describe('All Finding Store Tests', () => {
  describe('list', () => {
    it('replaces the findings of the targets a plugin ran, leaving every other target as it was', { meta: { steps: 0 } }, () => {
      // Arrange
      const record = openRecord(memoryPath)
      const kept = { key: 'b.ts:2', kind: 'throw' as const, target: 'b.ts#g', file: 'b.ts', line: 2, function: 'g', input: '[1]', sourceHash: 'h1' }
      const gone = { key: 'a.ts:1', kind: 'throw' as const, target: 'a.ts#f', file: 'a.ts', line: 1, function: 'f', input: '[1]', sourceHash: 'h2' }
      setFindings(record, { plugin: 'crush-fuzz', targets: [], findings: [kept, gone] })

      // Act
      setFindings(record, { plugin: 'crush-fuzz', targets: ['a.ts#f'], findings: [] })

      // Assert
      expect(getFindings(record)).toEqual([{ ...kept, plugin: 'crush-fuzz' }])
    })

    it('keeps the finding a second target left at a shared site when the first reruns and finds nothing', { meta: { steps: 0 } }, () => {
      // Arrange
      const record = openRecord(memoryPath)
      const first = { key: 'a.ts:1', kind: 'throw' as const, target: 'a.ts#f', file: 'a.ts', line: 1, function: 'f', input: '[1]', sourceHash: 'h' }
      const second = { ...first, target: 'a.ts#g', function: 'g' }
      setFindings(record, { plugin: 'crush-fuzz', targets: ['a.ts#f', 'a.ts#g'], findings: [first, second] })

      // Act
      setFindings(record, { plugin: 'crush-fuzz', targets: ['a.ts#f'], findings: [] })

      // Assert
      expect(getFindings(record)).toEqual([{ ...second, plugin: 'crush-fuzz' }])
    })

    it("keeps another plugin's findings for a target when one plugin reruns it", { meta: { steps: 0 } }, () => {
      // Arrange
      const record = openRecord(memoryPath)
      const finding = { key: 'a.ts:1', kind: 'throw' as const, target: 'a.ts#f', file: 'a.ts', line: 1, function: 'f', input: '[1]', sourceHash: 'h' }
      setFindings(record, { plugin: 'other', targets: [], findings: [finding] })
      setFindings(record, { plugin: 'crush-fuzz', targets: [], findings: [finding] })

      // Act
      setFindings(record, { plugin: 'crush-fuzz', targets: ['a.ts#f'], findings: [] })

      // Assert
      expect(getFindings(record)).toEqual([{ ...finding, plugin: 'other' }])
    })
  })
})
