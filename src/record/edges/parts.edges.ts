import { clearTestFiles } from './parts.db.ts'
import { isPartPathMissing } from './parts.fs.ts'
import { type MeasureWrite, type Record, writeDirectly } from './record.db.ts'

// A part and its checkpoints stand only while their test file does.
export const clearGoneTestFiles = (record: Record, root: string, write: MeasureWrite = writeDirectly): void => {
  write(() => clearTestFiles(record, (path) => isPartPathMissing(root, path)))
}
