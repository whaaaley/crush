import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { MutationSettings } from '../instrument/instrument.schema.ts'

export const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex')

// A unit's key in a verdict's reads: its file's path and its function's name, empty for the file's top level.
export const unitKeyOf = (path: string, name: string): string => JSON.stringify([path, name])

const unitFieldsInput = z.tuple([z.string(), z.string()])

export const unitFieldsOf = (key: string): [string, string] => unitFieldsInput.parse(JSON.parse(key))

// What a site's verdict from one test file rests on, each part of which a rerun's outcome can turn on.
// The riders are the witness tests, in order with their baseline ticks, fixing which tests rerun, which catches first, and each rerun's step limit, and with the question each answers, which decides whose catch is recorded as an answer's.
// Whether tests reached the site though none rides it decides between survived and unreached when no rider reruns, so it is part of the basis too.
// The reads are the digest of the units the file's run entered up to the site's last rerun.
export type BasisInput = { rules: string; riders: { key: string; ticks: number; answers: string | null }[]; isReachedUntold: boolean; reads: string }

export const basisOf = ({ rules, riders, isReachedUntold, reads }: BasisInput): string => hashOf(JSON.stringify([rules, riders.map(({ key, ticks, answers }) => [key, ticks, answers]), isReachedUntold, reads]))

// What every verdict rests on beside its riders and reads: the record's version, crush's own code and every setting the project passes to the command project, fork plugins included.
export type RulesKeyInput = { version: string; tool: string; settings: object }

export const rulesKeyOf = ({ version, tool, settings }: RulesKeyInput): string => hashOf(JSON.stringify([version, tool, settings]))

// What a whole plan rests on: every planned source and test file at its hash, the settings planning reads, the fork plugins and crush's own planning code.
export type PlanCacheKeyInput = { files: { path: string; hash: string }[]; settings: { entries: string[]; jsx: boolean; steps: boolean; mutation: MutationSettings }; plugins: string; tool: string }

// The key a plan's instrumented code is kept under, the same only while nothing planning reads has changed.
export const planCacheKeyOf = ({ files, settings, plugins, tool }: PlanCacheKeyInput): string => hashOf(JSON.stringify([files.map(({ path, hash }) => `${path}:${hash}`), settings, plugins, tool]))
