import { describe, expect, it } from 'vite-plus/test'
import { removalsOf, sitesOf } from './crush.testing.ts'
import { flagNameOf } from './fold.ts'
import { loopOnce } from './loop-once.crush.ts'

describe('loopOnce', () => {
  it('runs a for loop once inside a block declaring its flag, the flag failing its test from the second pass', { meta: { steps: 7895 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  let s = 0\n  for (let i = 0; i < n; i++) s += i\n  return s\n}\n')).toEqual([
      'repeat: const f = (n: number) => {\n  let s = 0\n  { let once = true; for (let i = 0; once && (i < n); once = false, i++) s += i }\n  return s\n}\n',
    ])
  })

  it('puts the flag of a for with no update after its last semicolon, past one a comment writes', { meta: { steps: 5819 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  for (let i = 0; i < n /* ; */; ) g()\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number) => {\n  { let once = true; for (let i = 0; once && (i < n) /* ; */; once = false) g() }\n  return n\n}\n',
    ])
  })

  it('keeps a labeled for loop labeled inside the block', { meta: { steps: 5824 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  outer: for (let i = 0; i < n; ) continue outer\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number) => {\n  { let once = true; outer: for (let i = 0; once && (i < n); once = false) continue outer }\n  return n\n}\n',
    ])
  })

  it('turns a while loop holding no jump of its own into an if', { meta: { steps: 4362 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  while (n > 1) n--\n  return n\n}\n')).toEqual(['repeat: const f = (n: number) => {\n  if (n > 1) n--\n  return n\n}\n'])
  })

  it('keeps a while loop a loop where an if would take the else written after it', { meta: { steps: 6373 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number, c: boolean) => {\n  if (c) while (n > 0) n--\n  else n = 5\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number, c: boolean) => {\n  if (c) for (let once = true; once && (n > 0); once = false) n--\n  else n = 5\n  return n\n}\n',
    ])
  })

  it('ends a body with its break after the last statement when the closing brace shares that line', { meta: { steps: 6698 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[], out: number[]) => {\n  for (const x of xs) {\n    out.push(x) }\n  return out\n}\n')).toEqual([
      'repeat: const f = (xs: number[], out: number[]) => {\n  for (const x of xs) {\n    out.push(x); break }\n  return out\n}\n',
    ])
  })

  it('leaves a for...of after its first item, bracing a bare body', { meta: { steps: 6304 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[], out: number[]) => {\n  for (const x of xs) out.push(x)\n  return out\n}\n')).toEqual([
      'repeat: const f = (xs: number[], out: number[]) => {\n  for (const x of xs) { out.push(x); break }\n  return out\n}\n',
    ])
  })

  it('leaves a for...in after its first key', { meta: { steps: 5848 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (o: object, out: string[]) => {\n  for (const k in o) out.push(k)\n  return out\n}\n')).toEqual([
      'repeat: const f = (o: object, out: string[]) => {\n  for (const k in o) { out.push(k); break }\n  return out\n}\n',
    ])
  })

  it('keeps a while loop a loop when its body breaks it, which an if could not hold', { meta: { steps: 6215 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  while (n > 1) {\n    if (n === 5) break\n    n--\n  }\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number) => {\n  for (let once = true; once && (n > 1); once = false) {\n    if (n === 5) break\n    n--\n  }\n  return n\n}\n',
    ])
  })

  it('turns a while loop into an if when its only break acts on a loop nested inside it', { meta: { steps: 8043 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number, xs: number[]) => {\n  while (n > 1) {\n    for (const x of xs) if (x) break\n    n--\n  }\n  return n\n}\n').filter((each) => each.includes('if (n > 1)'))).toEqual([
      'repeat: const f = (n: number, xs: number[]) => {\n  if (n > 1) {\n    for (const x of xs) if (x) break\n    n--\n  }\n  return n\n}\n',
    ])
  })

  it('closes a for head at its last parenthesis, past a block comment holding one', { meta: { steps: 7910 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  let s = 0\n  for (let i = 0; i < n; i++) /* ) */ s += i\n  return s\n}\n')).toEqual([
      'repeat: const f = (n: number) => {\n  let s = 0\n  { let once = true; for (let i = 0; once && (i < n); once = false, i++) /* ) */ s += i }\n  return s\n}\n',
    ])
  })

  it('closes a for head at its last parenthesis, past a line comment holding one', { meta: { steps: 7912 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  let s = 0\n  for (let i = 0; i < n; i++) // )\n    s += i\n  return s\n}\n')).toEqual([
      'repeat: const f = (n: number) => {\n  let s = 0\n  { let once = true; for (let i = 0; once && (i < n); once = false, i++) // )\n    s += i }\n  return s\n}\n',
    ])
  })

  it('keeps a labeled while a loop where an if would take the else written after it', { meta: { steps: 6803 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number, c: boolean) => {\n  if (c) loop: while (n > 0) n--\n  else n = 5\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number, c: boolean) => {\n  if (c) loop: for (let once = true; once && (n > 0); once = false) n--\n  else n = 5\n  return n\n}\n',
    ])
  })

  it('keeps a while a loop where an if would take an else written after the loop holding it', { meta: { steps: 8922 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number, c: boolean, xs: number[]) => {\n  if (c) for (const x of xs) while (n > x) n--\n  else n = 5\n  return n\n}\n').filter((each) => each.includes('once && (n > x)'))).toEqual([
      'repeat: const f = (n: number, c: boolean, xs: number[]) => {\n  if (c) for (const x of xs) for (let once = true; once && (n > x); once = false) n--\n  else n = 5\n  return n\n}\n',
    ])
  })

  it('keeps a while a loop when a loop inside it continues it by its label', { meta: { steps: 7833 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number, xs: number[]) => {\n  outer: while (n > 1) {\n    for (const x of xs) continue outer\n    n--\n  }\n  return n\n}\n').filter((each) => each.includes('once && (n > 1)'))).toEqual([
      'repeat: const f = (n: number, xs: number[]) => {\n  outer: for (let once = true; once && (n > 1); once = false) {\n    for (const x of xs) continue outer\n    n--\n  }\n  return n\n}\n',
    ])
  })

  it('adds the break as a last line of its own where the closing brace has one', { meta: { steps: 6671 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[], out: number[]) => {\n  for (const x of xs) {\n    out.push(x)\n  }\n  return out\n}\n')).toEqual([
      'repeat: const f = (xs: number[], out: number[]) => {\n  for (const x of xs) {\n    out.push(x)\n    break\n  }\n  return out\n}\n',
    ])
  })

  it('adds the break on a line of its own in a file whose lines end in carriage returns alone, ending it the same way', { meta: { steps: 6671 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[], out: number[]) => {\r  for (const x of xs) {\r    out.push(x)\r  }\r  return out\r}\r')).toEqual([
      'repeat: const f = (xs: number[], out: number[]) => {\r  for (const x of xs) {\r    out.push(x)\r    break\r  }\r  return out\r}\r',
    ])
  })

  it('indents the break one level past the brace of an empty body on lines of its own', { meta: { steps: 4111 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[]) => {\n  for (const x of xs) {\n  }\n  return xs\n}\n')).toEqual(['repeat: const f = (xs: number[]) => {\n  for (const x of xs) {\n    break\n  }\n  return xs\n}\n'])
  })

  it('adds the break after a last statement already closed by a semicolon', { meta: { steps: 6731 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[], out: number[]) => {\n  for (const x of xs) { out.push(x); }\n  return out\n}\n')).toEqual([
      'repeat: const f = (xs: number[], out: number[]) => {\n  for (const x of xs) { out.push(x); break }\n  return out\n}\n',
    ])
  })

  it('puts the break inside an empty body on one line', { meta: { steps: 4145 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[]) => {\n  for (const x of xs) {}\n  return xs\n}\n')).toEqual(['repeat: const f = (xs: number[]) => {\n  for (const x of xs) { break }\n  return xs\n}\n'])
  })

  it('braces a bare body already closed by a semicolon with the break after it', { meta: { steps: 6304 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[], out: number[]) => {\n  for (const x of xs) out.push(x);\n  return out\n}\n')).toEqual([
      'repeat: const f = (xs: number[], out: number[]) => {\n  for (const x of xs) { out.push(x); break }\n  return out\n}\n',
    ])
  })

  it('walks a generator yielding only the first item where the body continues its loop', { meta: { steps: 7703 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[], out: number[]) => {\n  for (const x of xs) { if (x) continue; out.push(x) }\n  return out\n}\n')).toEqual([
      'repeat: const f = (xs: number[], out: number[]) => {\n  for (const x of (function* (items) { for (const item of items) { yield item; return } })((xs))) { if (x) continue; out.push(x) }\n  return out\n}\n',
    ])
  })

  it('walks an object holding only the first key where a for...in body continues its loop', { meta: { steps: 7046 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (o: object, out: string[]) => {\n  for (const k in o) { if (k) continue; out.push(k) }\n  return out\n}\n')).toEqual([
      'repeat: const f = (o: object, out: string[]) => {\n  for (const k in (function (object) { for (const key in object) return { __proto__: null, [key]: 0 }; return { __proto__: null } })((o))) { if (k) continue; out.push(k) }\n  return out\n}\n',
    ])
  })

  it('walks a generator yielding only the first item where the body is a bare continue', { meta: { steps: 4087 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[]) => {\n  for (const x of xs) continue\n  return xs\n}\n')).toEqual([
      'repeat: const f = (xs: number[]) => {\n  for (const x of (function* (items) { for (const item of items) { yield item; return } })((xs))) continue\n  return xs\n}\n',
    ])
  })

  it('closes a for head with no update at its last parenthesis, past a block comment holding one', { meta: { steps: 5668 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  for (let i = 0; i < n;) /* ) */ n--\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number) => {\n  { let once = true; for (let i = 0; once && (i < n); once = false) /* ) */ n-- }\n  return n\n}\n',
    ])
  })

  it('puts the flag past the last semicolon of a head with no update, a space before it', { meta: { steps: 5644 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  for (let i = 0; i < n ;) n--\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number) => {\n  { let once = true; for (let i = 0; once && (i < n) ; once = false) n-- }\n  return n\n}\n',
    ])
  })

  it('indents a break on its own line as the last statement is, not as the brace', { meta: { steps: 6677 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[], out: number[]) => {\n  for (const x of xs) {\n      out.push(x)\n  }\n  return out\n}\n')).toEqual([
      'repeat: const f = (xs: number[], out: number[]) => {\n  for (const x of xs) {\n      out.push(x)\n      break\n  }\n  return out\n}\n',
    ])
  })

  it('adds the break after the last of several statements sharing the brace line', { meta: { steps: 8743 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[], out: number[]) => {\n  for (const x of xs) { out.push(x); out.push(x) }\n  return out\n}\n')).toEqual([
      'repeat: const f = (xs: number[], out: number[]) => {\n  for (const x of xs) { out.push(x); out.push(x); break }\n  return out\n}\n',
    ])
  })

  it('walks a generator yielding only the first item where a bare body holds a continue of the loop', { meta: { steps: 4874 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[]) => {\n  for (const x of xs) if (x) continue\n  return xs\n}\n')).toEqual([
      'repeat: const f = (xs: number[]) => {\n  for (const x of (function* (items) { for (const item of items) { yield item; return } })((xs))) if (x) continue\n  return xs\n}\n',
    ])
  })

  it('lets a loop through once when it walks only the first item', { meta: { steps: 4062 } }, () => {
    expect(sitesOf(loopOnce, 'const f = (xs: number[]) => {\n  for (const x of xs) continue\n  return xs\n}\n').map(({ forced }) => forced)).toEqual(['once'])
  })

  it('closes a for head with no update at its last parenthesis, past a line comment holding one', { meta: { steps: 5691 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  for (let i = 0; i < n;) // )\n    n--\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number) => {\n  { let once = true; for (let i = 0; once && (i < n); once = false) // )\n    n-- }\n  return n\n}\n',
    ])
  })

  it('closes a while head kept a loop at its last parenthesis, past a comment holding one', { meta: { steps: 6239 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  while (n > 1) /* ) */ {\n    if (n === 5) break\n    n--\n  }\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number) => {\n  for (let once = true; once && (n > 1); once = false) /* ) */ {\n    if (n === 5) break\n    n--\n  }\n  return n\n}\n',
    ])
  })

  it('closes a for head past a line comment ended by a carriage return alone', { meta: { steps: 5691 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\r  for (let i = 0; i < n;) // )\r    n--\r  return n\r}\r')).toEqual([
      'repeat: const f = (n: number) => {\r  { let once = true; for (let i = 0; once && (i < n); once = false) // )\r    n-- }\r  return n\r}\r',
    ])
  })

  it('closes a for head past a line comment ended by a line separator', { meta: { steps: 5691 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\u2028  for (let i = 0; i < n;) // )\u2028    n--\u2028  return n\u2028}\n')).toEqual([
      'repeat: const f = (n: number) => {\u2028  { let once = true; for (let i = 0; once && (i < n); once = false) // )\u2028    n-- }\u2028  return n\u2028}\n',
    ])
  })

  it('indents the break of an empty body ending its function one level past the brace', { meta: { steps: 3525 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[]) => {\n  for (const x of xs) {\n  }\n}\n')).toEqual(['repeat: const f = (xs: number[]) => {\n  for (const x of xs) {\n    break\n  }\n}\n'])
  })
})

describe('flagNameOf', () => {
  it('names the flag once when the file never writes it', { meta: { steps: 1 } }, () => {
    expect(flagNameOf('let a = 1')).toBe('once')
  })

  it('names the flag once2 when the file writes only once', { meta: { steps: 2 } }, () => {
    expect(flagNameOf('const once = 1')).toBe('once2')
  })

  it('counts past every name the file already writes', { meta: { steps: 3 } }, () => {
    expect(flagNameOf('const once = 1, once2 = 2')).toBe('once3')
  })
})
