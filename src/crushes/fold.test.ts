import { describe, expect, it } from 'vite-plus/test'
import { collapsedOf } from '../collapse/collapse.operations.ts'
import { itemAt } from '../utils/ast.ts'
import { parsedOf } from '../utils/ast.testing.ts'
import { removalsOf, sitesOf } from './crush.testing.ts'
import { headCloseOf, indentAt, indentEndPattern, lineRestPattern, opensBlockPattern, removed, shapeOf, wordPattern } from './fold.ts'
import { forceFork } from './force-fork.crush.ts'
import { loopOnce } from './loop-once.crush.ts'

describe('opensBlockPattern', () => {
  it('matches text a statement would read as a block, a function or a class declaration', { meta: { steps: 0 } }, () => {
    expect(['{ x: 1 }.x', 'function () {}.name', 'class {}.name', 'async function () {}'].map((text) => opensBlockPattern.test(text))).toEqual([true, true, true, true])
  })

  it('leaves text that reads the same as a statement, as a name starting with a keyword', { meta: { steps: 0 } }, () => {
    expect(['functions.x', 'classes', 'asyncFunction()', '(a) => {}'].map((text) => opensBlockPattern.test(text))).toEqual([false, false, false, false])
  })
})

describe('indentEndPattern', () => {
  it('stops at the first character past spaces and tabs', { meta: { steps: 0 } }, () => {
    expect(' \t x'.search(indentEndPattern)).toBe(3)
  })

  it('reaches the end of a line of nothing but spaces', { meta: { steps: 0 } }, () => {
    expect('  '.search(indentEndPattern)).toBe(2)
  })
})

describe('lineRestPattern', () => {
  it('matches spaces, one semicolon and the line end, or the end of the text', { meta: { steps: 0 } }, () => {
    expect([' ;\n', '\t\r\n', ';', ''].map((text) => lineRestPattern.test(text))).toEqual([true, true, true, true])
  })

  it('refuses a line where anything else follows the statement', { meta: { steps: 0 } }, () => {
    expect([' x\n', ';;\n', '; y'].map((text) => lineRestPattern.test(text))).toEqual([false, false, false])
  })
})

describe('wordPattern', () => {
  it('matches each name or key, never starting one at a digit', { meta: { steps: 0 } }, () => {
    expect('_a.$b 9c'.match(wordPattern)).toEqual(['_a', '$b', 'c'])
  })
})

describe('indentAt', () => {
  it('reads the indentation of the line an offset sits on', { meta: { steps: 15 } }, () => {
    expect(indentAt('a\n    b', 6)).toBe('    ')
  })

  it('stops at the line end on a blank line', { meta: { steps: 6 } }, () => {
    expect(indentAt('a\n  \nb', 3)).toBe('  ')
  })

  it('reads the line after any line terminator', { meta: { steps: 36 } }, () => {
    expect(['a\r  b', 'a\r\n  b', 'a\u2028  b', 'a\u2029  b'].map((source) => indentAt(source, source.length - 1))).toEqual(['  ', '  ', '  ', '  '])
  })
})

describe('shapeOf', () => {
  it('refuses the place of a node from another tree, naming it', { meta: { steps: 75 } }, () => {
    const source = 'g()\n'
    const shape = shapeOf(source, parsedOf(source, 'a.ts'))
    expect(() => shape.placeOf(parsedOf(source, 'b.ts').program)).toThrow('no entry for the place of Program at 0')
  })
})

describe('removed', () => {
  it('cuts a top-level statement with its own line', { meta: { steps: 159 } }, () => {
    const source = 'g()\nh()\n'
    const parsed = parsedOf(source, 'a.ts')
    const fallen = removed(shapeOf(source, parsed), itemAt(parsed.program.body, 0))
    expect(collapsedOf({ path: 'a.ts', source, fallen: [fallen] }).source).toBe('h()\n')
  })

  it('cuts only the statement where another shares its line before it', { meta: { steps: 4676 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  g(); if (a) h()\n  return 0\n}\n')).toEqual(['false: const f = (a: boolean) => {\n  g(); h()\n  return 0\n}\n', 'true: const f = (a: boolean) => {\n  g(); \n  return 0\n}\n'])
  })

  it('cuts only the statement where another shares its line after it', { meta: { steps: 4659 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) h(); g()\n  return 0\n}\n')).toEqual(['false: const f = (a: boolean) => {\n  h(); g()\n  return 0\n}\n', 'true: const f = (a: boolean) => {\n   g()\n  return 0\n}\n'])
  })
})

describe('kept', () => {
  it('drops what follows a kept exit when only a var before the statement is hoisted', { meta: { steps: 4718 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  var v = 0\n  if (a) return 1\n  return v\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  var v = 0\n  return 1\n}\n',
      'true: const f = (a: boolean) => {\n  var v = 0\n  return v\n}\n',
    ])
  })

  it('drops what follows a kept exit when only the kept block itself declares a var', { meta: { steps: 5047 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) { var w = 1; return w }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  var w = 1; return w\n}\n',
      'true: const f = (a: boolean) => {\n  return 0\n}\n',
    ])
  })

  it('drops what follows a kept block whose last statement exits', { meta: { steps: 5582 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) { g(); h(); return 1 }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  g(); h(); return 1\n}\n',
      'true: const f = (a: boolean) => {\n  return 0\n}\n',
    ])
  })

  it('drops what follows a kept exit when a later block declares only a let', { meta: { steps: 6782 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, b: boolean) => {\n  if (a) return 1\n  if (b) { let v = 2 }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean, b: boolean) => {\n  if (a) return 1\n  let v = 2\n  return 0\n}\n',
      'false: const f = (a: boolean, b: boolean) => {\n  return 1\n}\n',
      'true: const f = (a: boolean, b: boolean) => {\n  if (a) return 1\n  return 0\n}\n',
      'true: const f = (a: boolean, b: boolean) => {\n  if (b) { let v = 2 }\n  return 0\n}\n',
    ])
  })

  it('keeps the braces of a block declaring a clashing name after its first statement', { meta: { steps: 8526 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  const x = 1\n  if (a) {\n    g()\n    const x = 2\n    h(x)\n  }\n  return x\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  const x = 1\n  {\n    g()\n    const x = 2\n    h(x)\n  }\n  return x\n}\n',
      'true: const f = (a: boolean) => {\n  const x = 1\n  return x\n}\n',
    ])
  })

  describe(
    'isWrittenOutside',
    {
      meta: {
        justifies: [
          {
            id: 'crush|src/crushes/fold.ts|isWrittenOutside|1|!names.size',
            basis: '477ff6708f32b68a966befaeec643d282f547e8c06a042c294c73836bddbd035',
            reason: 'with no names the walk finds no write and answers false as the early return does, so the return only spares that walk of the function',
          },
        ],
      },
    },
    () => {
      it('keeps the braces of a block declaring a name its function writes only before it', { meta: { steps: 8138 } }, () => {
        expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  const x = 1\n  g(x)\n  if (a) {\n    const x = 2\n    h(x)\n  }\n}\n')).toEqual([
          'false: const f = (a: boolean) => {\n  const x = 1\n  g(x)\n  {\n    const x = 2\n    h(x)\n  }\n}\n',
          'true: const f = (a: boolean) => {\n  const x = 1\n  g(x)\n}\n',
        ])
      })
    },
  )

  it('unwraps a block whose only clashing name is a var nested deeper, which the function already sees', { meta: { steps: 7787 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, b: boolean, x: number) => {\n  if (a) {\n    if (b) { var x = 2 }\n    h()\n  }\n  return x\n}\n')).toEqual([
      'false: const f = (a: boolean, b: boolean, x: number) => {\n  if (a) {\n    var x = 2\n    h()\n  }\n  return x\n}\n',
      'false: const f = (a: boolean, b: boolean, x: number) => {\n  if (b) { var x = 2 }\n  h()\n  return x\n}\n',
      'true: const f = (a: boolean, b: boolean, x: number) => {\n  if (a) {\n    h()\n  }\n  return x\n}\n',
      'true: const f = (a: boolean, b: boolean, x: number) => {\n  return x\n}\n',
    ])
  })

  it('unwraps a block whose destructuring names a clashing key only as a property', { meta: { steps: 8524 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, o: O, y: number) => {\n  if (a) {\n    const { y: z } = o\n    h(z)\n  }\n  return y\n}\n')).toEqual([
      'false: const f = (a: boolean, o: O, y: number) => {\n  const { y: z } = o\n  h(z)\n  return y\n}\n',
      'true: const f = (a: boolean, o: O, y: number) => {\n  return y\n}\n',
    ])
  })

  it('moves out every line of an expression spanning lines in a kept block', { meta: { steps: 5299 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) {\n    g({\n      x: 1,\n    })\n  }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  g({\n    x: 1,\n  })\n  return 0\n}\n',
      'true: const f = (a: boolean) => {\n  return 0\n}\n',
    ])
  })

  it('leaves the lines of a template holding another template where they are', { meta: { steps: 5657 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) {\n    g(`a ${`b`}\n    c`)\n  }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  g(`a ${`b`}\n    c`)\n  return 0\n}\n',
      'true: const f = (a: boolean) => {\n  return 0\n}\n',
    ])
  })

  it('moves out the line right after a template ending its line', { meta: { steps: 6602 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) {\n    const s = `x\n    y`\n    h(s)\n  }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  const s = `x\n    y`\n  h(s)\n  return 0\n}\n',
      'true: const f = (a: boolean) => {\n  return 0\n}\n',
    ])
  })

  it('leaves the lines of a template opening the kept block where they are', { meta: { steps: 4966 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) {\n    `x\n    y`.trim()\n  }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  ;`x\n    y`.trim()\n  return 0\n}\n',
      'true: const f = (a: boolean) => {\n  return 0\n}\n',
    ])
  })

  it('moves out the lines of a kept block one column deeper than its if', { meta: { steps: 5195 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) {\n   g()\n   h()\n  }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  g()\n  h()\n  return 0\n}\n',
      'true: const f = (a: boolean) => {\n  return 0\n}\n',
    ])
  })

  it('keeps the braces of a block kept where no list holds the statement', { meta: { steps: 6093 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, c: boolean) => {\n  if (c) if (a) { g(); h() }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean, c: boolean) => {\n  if (a) { g(); h() }\n  return 0\n}\n',
      'false: const f = (a: boolean, c: boolean) => {\n  if (c) { g(); h() }\n  return 0\n}\n',
      'true: const f = (a: boolean, c: boolean) => {\n  if (c) {}\n  return 0\n}\n',
      'true: const f = (a: boolean, c: boolean) => {\n  return 0\n}\n',
    ])
  })

  it('opens a kept statement with no semicolon where no list holds it', { meta: { steps: 6386 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, c: boolean, x: number, y: number) => {\n  if (c) if (a) [x] = [y]\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean, c: boolean, x: number, y: number) => {\n  if (a) [x] = [y]\n  return 0\n}\n',
      'false: const f = (a: boolean, c: boolean, x: number, y: number) => {\n  if (c) [x] = [y]\n  return 0\n}\n',
      'true: const f = (a: boolean, c: boolean, x: number, y: number) => {\n  if (c) {}\n  return 0\n}\n',
      'true: const f = (a: boolean, c: boolean, x: number, y: number) => {\n  return 0\n}\n',
    ])
  })
})

describe('headCloseOf', () => {
  const closeOf = (source: string, testEnd: number, bodyStart: number): number => headCloseOf({ source, comments: parsedOf(source, 'a.ts').comments, testEnd, bodyStart })

  it('closes past the last parenthesis before the body, and none at the body', { meta: { steps: 11 } }, () => {
    expect(closeOf('((a))', 3, 4)).toBe(4)
  })

  it('skips a parenthesis in a line comment, and counts one on the line after it', { meta: { steps: 22 } }, () => {
    expect(closeOf('(a // )\n) + b', 2, 12)).toBe(9)
  })

  it('skips a parenthesis in a block comment, whose opening star closes nothing', { meta: { steps: 22 } }, () => {
    expect(closeOf('(a) /*/ ) */ + b', 2, 15)).toBe(3)
  })

  it('ends a line comment at a line separator', { meta: { steps: 22 } }, () => {
    expect(closeOf('(a // )\u2028) + b', 2, 12)).toBe(9)
  })

  it('ends a line comment at a carriage return', { meta: { steps: 22 } }, () => {
    expect(closeOf('(a // )\r) + b', 2, 12)).toBe(9)
  })

  it('counts no parenthesis in a line comment ending the source', { meta: { steps: 22 } }, () => {
    expect(closeOf('(a) // )', 2, 8)).toBe(3)
  })

  it('ends an empty block comment at its own close', { meta: { steps: 37 } }, () => {
    expect(closeOf('((a /**/ ) /* ) */) + b', 3, 20)).toBe(19)
  })

  it('counts a parenthesis right after a block comment', { meta: { steps: 13 } }, () => {
    expect(closeOf('(a /**/) + b', 2, 11)).toBe(8)
  })
})

describe('outerOf', () => {
  it('keeps a branch in its parentheses whole when a comment opens them', { meta: { steps: 5447 } }, () => {
    expect(removalsOf(forceFork, 'const f = (c: boolean, x: number, y: number) => {\n  const v = c ? ( /* note */x) : y\n  return v\n}\n')).toEqual([
      'false: const f = (c: boolean, x: number, y: number) => {\n  const v = ( /* note */x)\n  return v\n}\n',
      'true: const f = (c: boolean, x: number, y: number) => {\n  const v = y\n  return v\n}\n',
    ])
  })
})

describe('keptBranch', () => {
  it('leaves a kept object arm bare where it opens no statement', { meta: { steps: 5140 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  const v = a ? { x: 1 } : 2\n  return v\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  const v = { x: 1 }\n  return v\n}\n',
      'true: const f = (a: boolean) => {\n  const v = 2\n  return v\n}\n',
    ])
  })

  it('opens an object arm already in its own parentheses with only a semicolon', { meta: { steps: 4252 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  a ? ({ x: 1 }.x) : 2\n}\n')).toEqual(['false: const f = (a: boolean) => {\n  ;({ x: 1 }.x)\n}\n', 'true: const f = (a: boolean) => {\n  2\n}\n'])
  })

  it('leaves a member arm passed to a call as it is, since only the callee binds this', { meta: { steps: 5413 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, o: O, g: G) => g(a ? o.f : o.g)\n')).toEqual(['false: const f = (a: boolean, o: O, g: G) => g(o.f)\n', 'true: const f = (a: boolean, o: O, g: G) => g(o.g)\n'])
  })

  it('keeps a called member arm in its own parentheses unbound, as parentheses alone still bind this', { meta: { steps: 4464 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, o: O) => (a ? (o.f) : o.g)()\n')).toEqual(['false: const f = (a: boolean, o: O) => (0, (o.f))()\n', 'true: const f = (a: boolean, o: O) => (0, o.g)()\n'])
  })

  it('opens a kept arm with no semicolon where the statement holding it opens with a keyword', { meta: { steps: 4713 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, x: number, y: number) => {\n  return a ? [x] : [y]\n}\n')).toEqual([
      'false: const f = (a: boolean, x: number, y: number) => {\n  return [x]\n}\n',
      'true: const f = (a: boolean, x: number, y: number) => {\n  return [y]\n}\n',
    ])
  })
})

describe('groupingOf', () => {
  it('adds no edit where no parentheses group the folded side, so a crush changing text beside it still applies', { meta: { steps: 4673 } }, () => {
    const source = 'const f = (a: number, b: number) => {\n  const x = a && b\n  return x\n}\n'
    const [, keepLeft] = sitesOf(forceFork, source)
    const at = source.indexOf('= a')
    const negate = { edits: [{ start: at, end: at + 3, text: '= -a' }], dedents: [] }
    expect(keepLeft && collapsedOf({ path: 'a.ts', source, fallen: [negate, { edits: keepLeft.edits, dedents: keepLeft.dedents }] })).toEqual({
      source: 'const f = (a: number, b: number) => {\n  const x = -a\n  return x\n}\n',
      applied: [1, 0],
      covered: [],
      clashed: [],
      broken: [],
    })
  })
})

describe('unbound members', () => {
  it('keeps a called arm unbound through an optional chain, a non-null assertion and a type assertion', { meta: { steps: 24686 } }, () => {
    const arms = ['o?.f', 'o.f!', '(o.f as F)', '(o.f satisfies F)', '<F>o.f']
    expect(arms.map((arm) => removalsOf(forceFork, `const f = (a: boolean, o: O) => (a ? ${arm} : o.g)()\n`)[0])).toEqual(arms.map((arm) => `false: const f = (a: boolean, o: O) => (0, ${arm})()\n`))
  })

  it('keeps a tagging arm unbound through a non-null assertion and a type assertion', { meta: { steps: 16078 } }, () => {
    const arms = ['o.f!', '(o.f as F)', '<F>o.f']
    expect(arms.map((arm) => removalsOf(forceFork, `const f = (a: boolean, o: O) => (a ? ${arm} : o.g)\`x\`\n`)[0])).toEqual(arms.map((arm) => `false: const f = (a: boolean, o: O) => (0, ${arm})\`x\`\n`))
  })

  it('keeps a called arm unbound behind a type-only wrapper around the ternary', { meta: { steps: 29627 } }, () => {
    const calls = ['(a ? o.f : o.g)!()', '((a ? o.f : o.g) as F)()', '((a ? o.f : o.g) satisfies F)()', '(<F>(a ? o.f : o.g))()', '(a ? o.f : o.g)!`x`', 'delete (a ? o.f : o.g)!']
    expect(calls.map((call) => removalsOf(forceFork, `const f = (a: boolean, o: O) => ${call}\n`)[0])).toEqual([
      'false: const f = (a: boolean, o: O) => (0, o.f)!()\n',
      'false: const f = (a: boolean, o: O) => ((0, o.f) as F)()\n',
      'false: const f = (a: boolean, o: O) => ((0, o.f) satisfies F)()\n',
      'false: const f = (a: boolean, o: O) => (<F>(0, o.f))()\n',
      'false: const f = (a: boolean, o: O) => (0, o.f)!`x`\n',
      'false: const f = (a: boolean, o: O) => delete (0, o.f)!\n',
    ])
  })

  it('keeps a called side of a short-circuit unbound behind a type-only wrapper', { meta: { steps: 4065 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, o: O) => (a || o.f)!()\n')).toEqual(['false: const f = (a: boolean, o: O) => (a)!()\n', 'true: const f = (a: boolean, o: O) => (0, o.f)!()\n'])
  })

  it('keeps a deleted arm a member read, so delete removes nothing it did not', { meta: { steps: 4364 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, o: O) => delete (a ? o.f : o.g)\n')).toEqual(['false: const f = (a: boolean, o: O) => delete (0, o.f)\n', 'true: const f = (a: boolean, o: O) => delete (0, o.g)\n'])
  })

  it('keeps a called right side of a short-circuit unbound', { meta: { steps: 3804 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, o: O) => (a && o.f)()\n')).toEqual(['false: const f = (a: boolean, o: O) => (0, o.f)()\n', 'true: const f = (a: boolean, o: O) => (a)()\n'])
  })

  it('keeps a called left side of a short-circuit unbound', { meta: { steps: 3817 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, o: O) => (o.f || a)()\n')).toEqual(['false: const f = (a: boolean, o: O) => (0, o.f)()\n', 'true: const f = (a: boolean, o: O) => (a)()\n'])
  })

  it('keeps a tagging side of a short-circuit unbound', { meta: { steps: 4219 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, o: O) => (a && o.f)`x`\n')).toEqual(['false: const f = (a: boolean, o: O) => (0, o.f)`x`\n', 'true: const f = (a: boolean, o: O) => (a)`x`\n'])
  })
})

describe('jumpsIn', () => {
  it('reads a break inside a switch as acting on the switch', { meta: { steps: 6203 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  while (n > 1) {\n    switch (n) { case 2: break }\n    n--\n  }\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number) => {\n  if (n > 1) {\n    switch (n) { case 2: break }\n    n--\n  }\n  return n\n}\n',
    ])
  })

  it('reads a continue inside a switch as acting on the loop', { meta: { steps: 6206 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  while (n > 1) {\n    switch (n) { case 2: continue }\n    n--\n  }\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number) => {\n  for (let once = true; once && (n > 1); once = false) {\n    switch (n) { case 2: continue }\n    n--\n  }\n  return n\n}\n',
    ])
  })

  it('reads no jump inside a nested function as acting on the loop, even one naming its label', { meta: { steps: 8264 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number) => {\n  outer: while (n > 1) {\n    const g = () => { outer: for (;;) break outer }\n    n--\n  }\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number) => {\n  outer: if (n > 1) {\n    const g = () => { outer: for (;;) break outer }\n    n--\n  }\n  return n\n}\n',
    ])
  })

  it('reads only the kinds of jump asked for, letting a for...of that breaks end with a break', { meta: { steps: 7923 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (xs: number[], out: number[]) => {\n  for (const x of xs) { if (x) break; out.push(x) }\n  return out\n}\n')).toEqual([
      'repeat: const f = (xs: number[], out: number[]) => {\n  for (const x of xs) { if (x) break; out.push(x); break }\n  return out\n}\n',
    ])
  })
})

describe('takesElse', () => {
  it('turns a while in an else into an if, as no else follows it', { meta: { steps: 6363 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number, c: boolean) => {\n  if (c) n = 1\n  else while (n > 0) n--\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number, c: boolean) => {\n  if (c) n = 1\n  else if (n > 0) n--\n  return n\n}\n',
    ])
  })

  it('turns a while in a braced consequent into an if, as its braces keep the else outside', { meta: { steps: 6615 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number, c: boolean) => {\n  if (c) {\n    while (n > 0) n--\n  } else n = 5\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number, c: boolean) => {\n  if (c) {\n    if (n > 0) n--\n  } else n = 5\n  return n\n}\n',
    ])
  })

  it('turns a while in a do...while body into an if, as its while keeps the else outside', { meta: { steps: 8106 } }, () => {
    expect(removalsOf(loopOnce, 'const f = (n: number, m: number, c: boolean) => {\n  if (c) do while (n > 0) n--; while (m > 0)\n  else n = 5\n  return n\n}\n')).toEqual([
      'repeat: const f = (n: number, m: number, c: boolean) => {\n  if (c) do if (n > 0) n--; while (m > 0)\n  else n = 5\n  return n\n}\n',
    ])
  })
})
