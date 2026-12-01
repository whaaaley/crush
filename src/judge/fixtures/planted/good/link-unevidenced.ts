import { grade } from './same-result.ts'

export const gradeTwice = (score: number): string => grade(score) + grade(score)
