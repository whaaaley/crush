import { describe, expect, it } from 'vite-plus/test'
import { canonical, closerPattern, editOf, isMinified, keyOf, leadingPipePattern, loneParameterPattern, regexStartPattern, spacePattern } from './normalize.ts'

describe('canonical', () => {
  it('maps each kept character of a string, a lone parameter and a regex to its place in the source', { meta: { steps: 194 } }, () => {
    const offsets = [canonical("'ab'", 10), canonical('( x ) => x', 0), canonical('/a/gi', 0)].map((each) => each.offsets)
    expect(offsets).toEqual([
      [10, 11, 12, 13],
      [2, 6, 7, 9],
      [0, 1, 2, 3, 4],
    ])
  })

  it('drops whitespace and comments outside strings', { meta: { steps: 260 } }, () => {
    expect(canonical('a +  b // note\n/* more */ - c', 0).text).toBe('a+b-c')
  })

  it('keeps whitespace inside strings and templates', { meta: { steps: 176 } }, () => {
    expect(canonical('f("a b", `c d`)', 0).text).toBe('f("a b",`c d`)')
  })

  it('reads the code inside a template expression like any other code', { meta: { steps: 501 } }, () => {
    expect(canonical('`a ${f((x) => { return x })} b`', 0).text).toBe('`a ${f(x=>{return x})} b`')
  })

  it('ends a template expression at its own brace, with or without braces of its own inside', { meta: { steps: 304 } }, () => {
    expect([canonical('`a ${ x } b`', 0).text, canonical('`a ${ { } } b`', 0).text]).toEqual(['`a ${x} b`', '`a ${{}} b`'])
  })

  it('writes a single-quoted string holding no double quote in double quotes', { meta: { steps: 35 } }, () => {
    expect(canonical("'a b'", 0).text).toBe('"a b"')
  })

  it('keeps a single-quoted string holding a double quote as written', { meta: { steps: 35 } }, () => {
    expect(canonical(`'a"b'`, 0).text).toBe(`'a"b'`)
  })

  it('reads past an escaped quote to the end of its string', { meta: { steps: 135 } }, () => {
    expect(canonical("'it\\'s a' + b", 0).text).toBe(`"it\\'s a"+b`)
  })

  it('drops semicolons, trailing commas and the parentheses around a lone arrow parameter, which Babel prints its own way', { meta: { steps: 285 } }, () => {
    expect(canonical('(x) => f(a, b,);', 0).text).toBe('x=>f(a,b)')
  })

  it('keeps grouping parentheses, so a regrouped expression stays distinct', { meta: { steps: 422 } }, () => {
    expect([canonical('(a + b) * c', 0).text, canonical('a + b * c', 0).text]).toEqual(['(a+b)*c', 'a+b*c'])
  })

  it('keeps a space that keeps two words or two signs apart', { meta: { steps: 393 } }, () => {
    expect([canonical('typeof  x', 0).text, canonical('a - -b', 0).text, canonical('a--b', 0).text]).toEqual(['typeof x', 'a- -b', 'a--b'])
  })

  it('keeps a regex literal whole, its spaces, quotes and brackets included', { meta: { steps: 220 } }, () => {
    expect(canonical(`f(/[( ;'"]+/g, x)`, 0).text).toBe(`f(/[( ;'"]+/g,x)`)
  })

  it('reads a slash after return as a regex and after a value as a division', { meta: { steps: 396 } }, () => {
    expect([canonical('return /a b/', 0).text, canonical('a / b / c', 0).text]).toEqual(['return/a b/', 'a/b/c'])
  })

  it('writes regex flags in one order, which a regex reads in any order', { meta: { steps: 49 } }, () => {
    expect(canonical('/a/mgi', 0).text).toBe('/a/gim')
  })

  it("drops a union's leading pipe, which Babel leaves out", { meta: { steps: 338 } }, () => {
    expect(canonical('(x as\n  | A\n  | B)', 0).text).toBe('(x as A|B)')
  })

  it('places each kept character at the source offset it came from, a kept space at the character after it', { meta: { steps: 91 } }, () => {
    expect(canonical(' a  b', 10).offsets).toEqual([11, 14, 14])
  })
})

describe('editOf', () => {
  it('narrows a mutant to the text it changes, at the first offset that differs', { meta: { steps: 227 } }, () => {
    const source = 'a < b'
    expect(editOf(source, { mutator: 'EqualityOperator', start: 0, end: 5, replacement: 'a > b' })).toMatchObject({ at: 2, removed: '<', added: '>' })
  })

  it('places a pure insertion just past the last kept character before it', { meta: { steps: 254 } }, () => {
    const source = 'a < b'
    expect(editOf(source, { mutator: 'EqualityOperator', start: 0, end: 5, replacement: 'a <= b' })).toMatchObject({ at: 3, removed: '', added: '=' })
  })

  it('places an edit that only appends at the end of the shared text', { meta: { steps: 202 } }, () => {
    const source = 'f([])'
    expect(editOf(source, { mutator: 'ArrayDeclaration', start: 2, end: 4, replacement: '["Stryker was here"]' })).toMatchObject({ at: 3, removed: '', added: '"Stryker was here"' })
  })

  it('gives a wide span and a narrow span making the same change one key', { meta: { steps: 589 } }, () => {
    const source = 'g(a - b)'
    const wide = editOf(source, { mutator: 'ArithmeticOperator', start: 0, end: 8, replacement: 'g(a + b)' })
    const narrow = editOf(source, { mutator: 'ArithmeticOperator', start: 2, end: 7, replacement: 'a + b' })
    expect(keyOf(wide)).toBe(keyOf(narrow))
  })

  it('gives an insertion one place whichever dropped character a tool wrote it after', { meta: { steps: 735 } }, () => {
    const source = 'for (;;) {}'
    const babel = editOf(source, { mutator: 'ConditionalExpression', start: 0, end: 11, replacement: 'for (; false;) {}' })
    const crush = editOf(source, { mutator: 'ConditionalExpression', start: 6, end: 6, replacement: 'false' })
    expect([keyOf(babel), babel.at]).toEqual([keyOf(crush), 5])
  })

  it('gives a deletion beside repeated text one place whichever span it is written over', { meta: { steps: 643 } }, () => {
    const source = 'a?.f(x)?.g(y)'
    const narrow = editOf(source, { mutator: 'MethodExpression', start: 0, end: 7, replacement: 'a' })
    const wide = editOf(source, { mutator: 'MethodExpression', start: 0, end: 13, replacement: 'a?.g(y)' })
    expect(keyOf(wide)).toBe(keyOf(narrow))
  })

  it('gives replacements differing only in layout one key', { meta: { steps: 665 } }, () => {
    const source = 'f((x) => x + 1)'
    const babel = editOf(source, { mutator: 'ArithmeticOperator', start: 2, end: 14, replacement: 'x => x - 1' })
    const crush = editOf(source, { mutator: 'ArithmeticOperator', start: 9, end: 14, replacement: 'x - 1' })
    expect(keyOf(babel)).toBe(keyOf(crush))
  })

  it('gives a regrouped expression and an ungrouped one two keys', { meta: { steps: 1008 } }, () => {
    const source = 'a ?? b && c'
    const grouped = editOf(source, { mutator: 'LogicalOperator', start: 0, end: 11, replacement: '(a ?? b) || c' })
    const flat = editOf(source, { mutator: 'LogicalOperator', start: 0, end: 11, replacement: 'a ?? b || c' })
    expect(keyOf(grouped)).not.toBe(keyOf(flat))
  })

  it('gives regex mutants that differ only by a space two keys', { meta: { steps: 265 } }, () => {
    const source = '/a b/'
    const spaced = editOf(source, { mutator: 'Regex', start: 0, end: 5, replacement: '/a  b/' })
    const joined = editOf(source, { mutator: 'Regex', start: 0, end: 5, replacement: '/ab/' })
    expect(keyOf(spaced)).not.toBe(keyOf(joined))
  })

  it('gives `a - -b` and `a--b` two keys', { meta: { steps: 502 } }, () => {
    const source = 'a + -b'
    const spaced = editOf(source, { mutator: 'ArithmeticOperator', start: 0, end: 6, replacement: 'a - -b' })
    const joined = editOf(source, { mutator: 'ArithmeticOperator', start: 0, end: 6, replacement: 'a--b' })
    expect(keyOf(spaced)).not.toBe(keyOf(joined))
  })

  it('gives the same change by two mutators two keys', { meta: { steps: 156 } }, () => {
    const source = '!a'
    const unary = editOf(source, { mutator: 'BooleanLiteral', start: 0, end: 2, replacement: 'a' })
    const other = editOf(source, { mutator: 'UnaryOperator', start: 0, end: 2, replacement: 'a' })
    expect(keyOf(unary)).not.toBe(keyOf(other))
  })
})

describe('isMinified', () => {
  it('reads a file whose lines average over 500 characters as minified', { meta: { steps: 0 } }, () => {
    expect([isMinified('a'.repeat(501)), isMinified(`${'a'.repeat(400)}\n${'a'.repeat(400)}`)]).toEqual([true, false])
  })
})

describe('patterns', () => {
  it('spacePattern matches a whitespace character', { meta: { steps: 0 } }, () => {
    expect([' ', '\n', 'a'].map((char) => spacePattern.test(char))).toEqual([true, true, false])
  })

  it('leadingPipePattern matches code ending where a type begins', { meta: { steps: 0 } }, () => {
    expect(['x as\n  ', 'a: ', 'f<', 'has ', 'a + '].map((code) => leadingPipePattern.test(code))).toEqual([true, true, true, false, false])
  })

  it('loneParameterPattern matches a lone arrow parameter in parentheses', { meta: { steps: 0 } }, () => {
    expect(['(x) =>', '( a ) => b', '(x, y) =>', '(x)'].map((code) => new RegExp(loneParameterPattern.source).test(code))).toEqual([true, true, false, false])
  })

  it('regexStartPattern matches code ending where a value is expected', { meta: { steps: 0 } }, () => {
    expect(['', 'f(', 'x = ', 'return ', 'a ', 'f() ', 'xs[0]', 'treturn '].map((code) => regexStartPattern.test(code))).toEqual([true, true, true, true, false, false, false, false])
  })

  it('closerPattern matches code whose next character after whitespace closes a bracket', { meta: { steps: 0 } }, () => {
    expect([' )', '\n ]', '}', ' a)'].map((code) => closerPattern.test(code))).toEqual([true, true, true, false])
  })
})
