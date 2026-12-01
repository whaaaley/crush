import { relative } from 'node:path'
import { describe, expect, inject, it } from 'vite-plus/test'
import { z } from 'zod'
import { locate } from '../../utils/ast.ts'
import { safe, safeAsync } from '../../utils/safe.ts'
import { corpusFilesOf, readCorpusSource } from '../edges/corpus.fs.ts'
import { strykerParityProvideKey } from '../edges/vitest.ts'
import { overflows, parsedAsModule, problemsOf, skipOf, summaryOf, tallyOf } from '../parity.operations.ts'
import { compare } from './compare.ts'
import { portsIn } from './edges/ports.ts'
import { explain, pairArrowBodies, type Site } from './intended.ts'
import { isMinified } from './normalize.ts'
import { corpusImportResolverOf, crushMutants, insideFunction, narrowed, scanOf, sitesOf, spanFits, strykerMutants, type Unmatched } from './sides.ts'
import { strykerParityInput } from './stryker.schema.ts'

// A full corpus run takes many minutes, so the walk stops starting files once this passes and the run fails as incomplete.
const budgetMs = 90 * 60 * 1000

const progressEvery = 1000

// Vitest holds a test's console output until it ends and drops it when the test passes, so progress and results go straight to the streams.
const print = (line: string): void => {
  process.stdout.write(`${line}\n`)
}

const input = strykerParityInput.safeParse(inject(strykerParityProvideKey))
if (!input.success) throw new Error(z.prettifyError(input.error))
const { folder, ports: src, every } = input.data

// One port bug as `stryker only StringLiteral at 3:9: 'a' > ""`, beside the node types at its span.
const describeSite = (source: string, { edit: { mutator, mutant }, side, contexts }: Site): string => {
  const { line, column } = locate(source)(mutant.start)
  const shapes = contexts.map(({ node, parent, key }) => `${parent.type}.${key} ${node.type}`).join(', ')
  return `${side} only ${mutator} at ${line}:${column + 1}: ${JSON.stringify(source.slice(mutant.start, mutant.end))} > ${JSON.stringify(mutant.replacement)} (${shapes || 'no node at its span'})`
}

const bump = (map: Map<string, number>, key: string, by = 1): void => {
  map.set(key, (map.get(key) ?? 0) + by)
}

describe('All Stryker Parity Tests', () => {
  it(
    "matches StrykerJS's mutants with crush's ports on every corpus file, apart from the intended differences",
    async () => {
      const ports = await portsIn(src)
      const files = corpusFilesOf(folder)
      const resolveImport = corpusImportResolverOf(folder, files)
      const tally = tallyOf()
      const skipped = { commonjs: 0, jsx: 0, minified: 0, unparsed: 0 }
      const counts = { matched: 0, bugs: 0 }
      const reasons = new Map<string, number>()
      const bugsByMutator = new Map<string, number>()
      const started = performance.now()
      let read = 0
      let gone = 0
      let undecodable = 0
      for (const path of files) {
        if (performance.now() - started > budgetMs) break
        read++
        if (read % progressEvery === 0) print(`parity:stryker: ${read}/${files.length} files, ${Math.round((performance.now() - started) / 1000)}s`)
        const where = relative(folder, path)
        // Another session can move a file between the walk and its read, which leaves nothing to compare.
        const { data: source, error: readError } = readCorpusSource(path)
        if (readError) {
          gone++
          continue
        }

        const skip = skipOf(path)
        if (skip) {
          skipped[skip]++
          continue
        }

        // StrykerJS reprints each mutant's whole node, so a minified bundle's long lines make every replacement most of the file and exhaust the heap.
        if (isMinified(source)) {
          skipped.minified++
          continue
        }

        // Oxc builds its tree lazily and throws on a string it cannot decode, as a lone surrogate escape.
        const { data: errorCount, error: parseError } = safe(() => parsedAsModule(source, path).errors.length)
        if (parseError) {
          undecodable++
          continue
        }

        if (errorCount) {
          skipped.unparsed++
          continue
        }

        const fail = (side: string, error: Error): void => {
          if (overflows(error) && side === 'StrykerJS') tally.oracleOverflowed++
          else if (overflows(error)) tally.crushOverflowed++
          else tally.failed++
          print(`mutants failed in ${where}: ${side} threw ${error.message}`)
        }

        const { data: scan, error: scanError } = scanOf({ source, path, ports, resolveImport })
        if (scanError) {
          fail('crush', scanError)
          continue
        }

        // A walk too deep for the stack overflows inside crush's mutators, which the tally counts apart from a failed check.
        const { data: crush, error: crushError } = safe(() => crushMutants(scan))
        if (crushError) {
          fail('crush', crushError)
          continue
        }

        // oxlint-disable-next-line no-await-in-loop -- one file's StrykerJS run at a time, so a corpus of tens of thousands of files never holds every parse in memory at once
        const { data: stryker, error: strykerError } = await safeAsync(() => strykerMutants({ source, path }))
        if (strykerError) {
          fail('StrykerJS', strykerError)
          continue
        }

        const inside = stryker.filter((mutant) => insideFunction(scan, mutant)).map((mutant) => narrowed(scan, source, mutant))
        const { matched, onlyStryker, onlyCrush } = compare({ source, stryker: inside, crush, fits: (a, b) => spanFits(scan, a, b) })
        counts.matched += matched
        const arrows = pairArrowBodies({ stryker: onlyStryker, crush: onlyCrush, arrows: scan.arrows })
        if (arrows.paired) bump(reasons, 'arrow-body-only', arrows.paired)
        const unmatched = [...arrows.stryker.map((edit): Unmatched => ({ edit, side: 'stryker' })), ...arrows.crush.map((edit): Unmatched => ({ edit, side: 'crush' }))]
        const bugs: Site[] = []
        for (const site of sitesOf(scan, unmatched)) {
          const reason = explain(site)
          if (reason) bump(reasons, reason.name)
          else {
            bugs.push(site)
            bump(bugsByMutator, `${site.side} only ${site.edit.mutator}`)
          }
        }

        const [first] = bugs.sort((a, b) => a.edit.at - b.edit.at)
        if (!first) {
          tally.same++
          continue
        }

        tally.differ++
        counts.bugs += bugs.length
        print(`mutants differ in ${where}: ${matched} matched, ${bugs.length} port bugs`)
        for (const site of every ? bugs : [first]) print(`  ${describeSite(source, site)}`)
      }

      const seconds = Math.round((performance.now() - started) / 1000)
      print(`parity:stryker: ${read} of ${files.length} files under ${folder} in ${seconds}s, ${gone} gone before their read, ${undecodable} undecodable, ports from ${src}`)
      print(`skipped: ${skipped.commonjs} commonjs, ${skipped.jsx} jsx, ${skipped.minified} minified, ${skipped.unparsed} unparsed`)
      print(`${counts.matched} mutants matched, ${counts.bugs} port bugs`)
      print(summaryOf('mutants', tally))
      for (const [name, count] of [...reasons].toSorted(([a], [b]) => a.localeCompare(b))) print(`intended ${name}: ${count}`)
      for (const [name, count] of [...bugsByMutator].toSorted(([a], [b]) => a.localeCompare(b))) print(`port bug ${name}: ${count}`)
      expect(problemsOf({ total: files.length, read, undecodable, tallies: { mutants: tally } })).toEqual([])
    },
    budgetMs + 60_000,
  )
})
