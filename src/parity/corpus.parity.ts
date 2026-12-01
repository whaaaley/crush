import { relative } from 'node:path'
import { describe, expect, inject, it } from 'vite-plus/test'
import { z } from 'zod'
import { safe } from '../utils/safe.ts'
import { corpusFilesOf, readCorpusSource } from './edges/corpus.fs.ts'
import { portsIn } from './edges/ports.ts'
import { parityProvideKey } from './edges/vitest.ts'
import { type Check, checks, oracles, outcomesOf } from './compare.ts'
import { parsedAsModule, problemsOf, skipOf, summaryOf, type Tally, tallyOf } from './parity.operations.ts'
import { parityInput } from './parity.schema.ts'

// A full corpus run takes minutes, so the walk stops starting files once this passes and the run fails as incomplete.
const budgetMs = 60 * 60 * 1000

const progressEvery = 1000

// Vitest holds a test's console output until it ends and drops it when the test passes, so progress and results go straight to the streams.
const print = (line: string): void => {
  process.stdout.write(`${line}\n`)
}

const input = parityInput.safeParse(inject(parityProvideKey))
if (!input.success) throw new Error(z.prettifyError(input.error))
const { folder, ports: src } = input.data

describe('All Parity Tests', () => {
  it(
    "matches ESLint's code paths and eslint-scope's scopes on every corpus file",
    async () => {
      const ports = await portsIn(src)
      const files = corpusFilesOf(folder)
      const tallies: Record<Check, Tally> = { 'code paths': tallyOf(), scopes: tallyOf() }
      const skipped = { commonjs: 0, jsx: 0, unparsed: 0 }
      const started = performance.now()
      let read = 0
      let gone = 0
      let undecodable = 0
      for (const path of files) {
        if (performance.now() - started > budgetMs) break
        read++
        if (read % progressEvery === 0) print(`parity: ${read}/${files.length} files, ${Math.round((performance.now() - started) / 1000)}s`)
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

        // Oxc builds its tree lazily and throws on a string it cannot decode, as a lone surrogate escape.
        const moduleTree = (): Pick<ReturnType<typeof parsedAsModule>, 'program' | 'errors'> => {
          const parsed = parsedAsModule(source, path)
          return { program: parsed.program, errors: parsed.errors }
        }
        const { data: result, error: parseError } = safe(moduleTree)
        if (parseError) {
          undecodable++
          continue
        }

        if (result.errors.length) {
          skipped.unparsed++
          continue
        }

        const outcomes = outcomesOf({ ports, program: result.program, source, path })
        for (const check of checks) {
          const tally = tallies[check]
          const outcome = outcomes[check]
          const where = relative(folder, path)
          switch (outcome.kind) {
            case 'same':
              tally.same++
              break
            case 'differ':
              tally.differ++
              print(`${check} differ in ${where}: ${outcome.difference}`)
              break
            case 'failed':
              tally.failed++
              print(`${check} failed in ${where}: ${outcome.side === 'crush' ? 'crush' : oracles[check]} threw ${outcome.message}`)
              break
            case 'overflowed':
              if (outcome.side === 'crush') tally.crushOverflowed++
              else tally.oracleOverflowed++
              print(`${check} overflowed in ${where}: ${outcome.side === 'crush' ? 'crush' : oracles[check]} ran out of stack`)
              break
          }
        }
      }

      const seconds = Math.round((performance.now() - started) / 1000)
      print(`parity: ${read} of ${files.length} files under ${folder} in ${seconds}s, ${gone} gone before their read, ${undecodable} undecodable, ports from ${src}`)
      print(`skipped: ${skipped.commonjs} commonjs, ${skipped.jsx} jsx, ${skipped.unparsed} unparsed`)
      for (const check of checks) print(summaryOf(check, tallies[check]))
      expect(problemsOf({ total: files.length, read, undecodable, tallies })).toEqual([])
    },
    budgetMs + 60_000,
  )
})
