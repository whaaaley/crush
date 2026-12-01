import { collapsedOf } from '../collapse/collapse.operations.ts'
import { collapseInput } from '../collapse/collapse.schema.ts'
import { forksOf } from '../decisions/decisions.ts'
import { cfgOf } from '../graph/cfg/cfg.ts'
import { parsedOf } from '../utils/ast.testing.ts'
import type { Crush, Site } from './crush.ts'
import { shapeOf } from './fold.ts'
import { dataOf } from '../utils/safe.testing.ts'

// Every site one crush finds in a source, in the order it finds them.
export const sitesOf = (crush: Crush, source: string): Site[] => {
  const parsed = parsedOf(source, 'a.ts')
  const forks = forksOf(dataOf(cfgOf({ source, parsed, project: new Map() })).decisions)
  return crush.sitesIn({ source, parsed, forks, shape: shapeOf(source, parsed) })
}

// The program each site of one crush leaves in a source, by its side, in side order.
export const removalsOf = (crush: Crush, source: string): string[] => {
  // Each removal crosses into collapse through its schema, as the report hands it, so a fold leaving a malformed edit or dedent fails here.
  return sitesOf(crush, source)
    .map(({ side, edits, dedents }) => `${side}: ${collapsedOf(collapseInput.parse({ path: 'a.ts', source, fallen: [{ edits, dedents }] })).source}`)
    .toSorted()
}
