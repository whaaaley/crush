import { itemAt } from '../../utils/lookup.ts'

// One mutant as either tool reports it: the span of source it replaces and the text it puts there.
export type Mutant = { mutator: string; start: number; end: number; replacement: string }

// The smallest change a mutant makes, at a source offset, so a wide span and a narrow one making the same change match.
export type Edit = { mutator: string; at: number; removed: string; added: string; mutant: Mutant }

// Code as Babel would print it for comparison, beside the source offset each kept character came from.
type Canonical = { text: string; offsets: number[] }

const quotes: ReadonlySet<string> = new Set(["'", '"'])

// Matches one whitespace character.
export const spacePattern = /\s/

// Matches one character of a word: a name, a keyword or a number.
const wordPattern = /[\w$]/

// Matches code that closes a bracket next, after any whitespace, which makes a comma before it trailing.
export const closerPattern = /^\s*[)\]}]/

// Matches code ending where a type begins, after `as`, `:`, `<`, `=`, `,` or `(`, where a union's leading `|` Babel leaves out may follow.
export const leadingPipePattern = /(?:\bas|[:<=,(])\s*$/

// Matches a lone arrow parameter in parentheses, as `(x) =>`, which Babel prints bare.
export const loneParameterPattern = /\(\s*([\w$]+)\s*\)(?=\s*=>)/y

// Matches code ending where a value is expected, so a `/` after it opens a regex rather than dividing.
export const regexStartPattern = /(?:^|[^\w$)\]\s]|(?:^|[^\w$.])(?:return|typeof|case|do|else|in|of|new|delete|void|throw|instanceof|yield|await))\s*$/

// Babel ends every statement with a semicolon and drops a trailing comma, so neither tells two mutants apart.
const dropped: ReadonlySet<string> = new Set([';'])

// The index just past the string opened at `from`, skipping escaped characters.
const closingOf = (code: string, from: number): number => {
  const quote = code.charAt(from)
  let at = from + 1
  while (at < code.length && code.charAt(at) !== quote) at += code.charAt(at) === '\\' ? 2 : 1
  return Math.min(at + 1, code.length)
}

// The index just past the regex body opened at `from`, or -1 where no closing `/` comes before the line ends.
const regexEndOf = (code: string, from: number): number => {
  let isInClass = false
  for (let at = from + 1; at < code.length; at++) {
    const char = code.charAt(at)
    if (char === '\n') return -1
    if (char === '\\') at++
    else if (char === '[') isInClass = true
    else if (char === ']') isInClass = false
    else if (char === '/' && !isInClass) return at + 1
  }

  return -1
}

// A single-quoted string holding no double quote reads the same in double quotes, the form Babel prints.
const requoted = (literal: string): string => (literal.startsWith("'") && !literal.includes('"') ? `"${literal.slice(1, -1)}"` : literal)

// Two words, or two signs that would read as `++` or `--`, need the space between them kept.
const joins = (before: string, after: string): boolean => (wordPattern.test(before) && wordPattern.test(after)) || ((before === '+' || before === '-') && before === after)

export const canonical = (code: string, base: number): Canonical => {
  let text = ''
  const offsets: number[] = []
  let isSeparated = false
  // A kept space takes the offset of the character after it.
  const emit = (chars: string, offset: (index: number) => number): void => {
    if (isSeparated && text && chars && joins(text.charAt(text.length - 1), chars.charAt(0))) {
      text += ' '
      offsets.push(base + offset(0))
    }

    isSeparated = false
    text += chars
    for (let index = 0; index < chars.length; index++) offsets.push(base + offset(index))
  }

  const keep = (from: number, to: number): void => emit(code.slice(from, to), (index) => from + index)

  // Template text is kept as written up to its close or its next `${`, whose code is read like any other until its matching `}`.
  const depths: number[] = []
  let at = 0
  const readTemplateText = (): void => {
    let end = at
    while (end < code.length && code.charAt(end) !== '`' && code.slice(end, end + 2) !== '${') end += code.charAt(end) === '\\' ? 2 : 1
    const isOpening = code.slice(end, end + 2) === '${'
    const stop = Math.min(end + (isOpening ? 2 : 1), code.length)
    keep(at, stop)
    if (isOpening) depths.push(0)
    at = stop
  }

  while (at < code.length) {
    const char = code.charAt(at)
    const pair = code.slice(at, at + 2)
    const depth = depths.at(-1)
    loneParameterPattern.lastIndex = at
    const lone = char === '(' ? loneParameterPattern.exec(code) : null
    const regexEnd = char === '/' && pair !== '//' && pair !== '/*' && regexStartPattern.test(code.slice(Math.max(0, at - 16), at)) ? regexEndOf(code, at) : -1
    if (char === '`') {
      keep(at, at + 1)
      at++
      readTemplateText()
    } else if (depth !== undefined && (char === '{' || char === '}')) {
      keep(at, at + 1)
      at++
      if (char === '{') depths[depths.length - 1] = depth + 1
      else if (depth > 0) depths[depths.length - 1] = depth - 1
      else {
        depths.pop()
        readTemplateText()
      }
    } else if (quotes.has(char)) {
      const close = closingOf(code, at)
      const start = at
      emit(requoted(code.slice(at, close)), (index) => start + Math.min(index, close - start - 1))
      at = close
    } else if (lone) {
      const [whole, name = ''] = lone
      const start = at + whole.indexOf(name)
      emit(name, (index) => start + index)
      at += whole.length
      isSeparated = true
    } else if (regexEnd !== -1) {
      // A regex is kept whole, its flags in one order, since a regex reads its flags in any order.
      let flagsEnd = regexEnd
      while (flagsEnd < code.length && wordPattern.test(code.charAt(flagsEnd))) flagsEnd++
      const flags = code.slice(regexEnd, flagsEnd).split('').toSorted().join('')
      const start = at
      emit(`${code.slice(at, regexEnd)}${flags}`, (index) => start + index)
      at = flagsEnd
    } else if (pair === '//') {
      const newline = code.indexOf('\n', at)
      at = newline === -1 ? code.length : newline
      isSeparated = true
    } else if (pair === '/*') {
      const close = code.indexOf('*/', at + 2)
      at = close === -1 ? code.length : close + 2
      isSeparated = true
    } else if (spacePattern.test(char) || dropped.has(char) || (char === ',' && closerPattern.test(code.slice(at + 1))) || (pair === '| ' && leadingPipePattern.test(code.slice(Math.max(0, at - 32), at)))) {
      at++
      isSeparated = true
    } else {
      keep(at, at + 1)
      at++
    }
  }

  return { text, offsets }
}

// The mutant's change with the text both sides share at either end cut away, placed at the first source offset that differs.
export const editOf = (source: string, mutant: Mutant): Edit => {
  const { mutator, start, end, replacement } = mutant
  const original = canonical(source.slice(start, end), start)
  const changed = canonical(replacement, 0).text
  const shorter = Math.min(original.text.length, changed.length)
  let prefix = 0
  while (prefix < shorter && original.text.charAt(prefix) === changed.charAt(prefix)) prefix++
  let suffix = 0
  while (suffix < shorter - prefix && original.text.charAt(original.text.length - 1 - suffix) === changed.charAt(changed.length - 1 - suffix)) suffix++
  // A pure deletion beside repeated text, as `?.filter(f)` before `?.map(g)`, can sit at several places, so it slides to the leftmost one.
  const width = original.text.length - suffix - prefix
  if (changed.length === prefix + suffix) {
    while (prefix > 0 && original.text.charAt(prefix - 1) === original.text.charAt(prefix - 1 + width)) {
      prefix--
      suffix++
    }
  }

  const removed = original.text.slice(prefix, original.text.length - suffix)
  const kept = original.offsets[prefix - 1]
  const at = removed ? itemAt(original.offsets, prefix) : anchorOf(source, kept === undefined ? start : kept + 1)
  return { mutator, at, removed, added: changed.slice(prefix, changed.length - suffix), mutant }
}

// A pure insertion sits just past the last source character canonical keeps before it, so `for (;;)` takes `false` at one place whichever semicolon a tool wrote it after.
const anchorOf = (source: string, from: number): number => {
  let at = from
  while (at > 0 && (spacePattern.test(source.charAt(at - 1)) || dropped.has(source.charAt(at - 1)))) at--
  return at
}

// Hand-written code averages well under this many characters a line, where a minified bundle runs to thousands.
const minifiedLineLength = 500

// Whether a file reads as a minified bundle, by its average line length.
export const isMinified = (source: string): boolean => source.length / source.split('\n').length > minifiedLineLength

export const keyOf = ({ mutator, at, removed, added }: Edit): string => `${mutator}\u0000${at}\u0000${removed}\u0000${added}`
