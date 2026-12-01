import { describe, expect, it } from 'vite-plus/test'
import { collapsedOf } from './collapse.operations.ts'
import type { Fallen } from './collapse.schema.ts'

const path = 'a.ts'
const edit = (start: number, end: number, text: string): Fallen => ({ edits: [{ start, end, text }], dedents: [] })

describe('collapsedOf', () => {
  it('applies every fallen crush that meets no other, at its original offsets', { meta: { steps: 44 } }, () => {
    expect(collapsedOf({ path, source: 'f(a, b)', fallen: [edit(2, 3, '1'), edit(5, 6, '2')] })).toEqual({ source: 'f(1, 2)', applied: [0, 1], covered: [], clashed: [], broken: [] })
  })

  it('drops a crush whose edits sit inside text a wider kept crush already changed', { meta: { steps: 31 } }, () => {
    expect(collapsedOf({ path, source: 'if (a && b) c()', fallen: [edit(4, 10, 'b'), edit(0, 15, '')] })).toEqual({ source: '', applied: [1], covered: [0], clashed: [], broken: [] })
  })

  it('refuses a crush overlapping a kept one only in part, since each fell alone and never together', { meta: { steps: 33 } }, () => {
    expect(collapsedOf({ path, source: 'f(a + b)', fallen: [edit(2, 5, 'x +'), edit(4, 7, 'y')] })).toEqual({ source: 'f(x + b)', applied: [0], covered: [], clashed: [1], broken: [] })
  })

  it('drops a second crush on the very span a kept one already changed', { meta: { steps: 33 } }, () => {
    expect(collapsedOf({ path, source: 'if (a) b()', fallen: [edit(4, 5, 'true'), edit(4, 5, 'false')] })).toEqual({ source: 'if (true) b()', applied: [0], covered: [1], clashed: [], broken: [] })
  })

  it('refuses a crush adding other text at the very place a kept one adds its own, where neither order is known right', { meta: { steps: 48 } }, () => {
    const fallen = [
      {
        edits: [
          { start: 2, end: 2, text: '(' },
          { start: 3, end: 3, text: ')' },
        ],
        dedents: [],
      },
      {
        edits: [
          { start: 2, end: 2, text: '[' },
          { start: 3, end: 3, text: ']' },
        ],
        dedents: [],
      },
    ]
    expect(collapsedOf({ path, source: 'f(a)', fallen })).toEqual({ source: 'f((a))', applied: [0], covered: [], clashed: [1], broken: [] })
  })

  it('applies two crushes adding the same text at one place', { meta: { steps: 78 } }, () => {
    expect(collapsedOf({ path, source: 'f(a)', fallen: [edit(2, 2, '('), edit(2, 2, '('), edit(3, 3, '))')] }).source).toBe('f(((a)))')
  })

  it('backs off a crush whose text, with those kept before it, no longer parses', { meta: { steps: 90 } }, () => {
    const source = 'switch (k) {\n  case 1:\n  case 2:\n    f()\n}\n'
    expect(collapsedOf({ path, source, fallen: [edit(13, 23, ''), edit(25, 32, '')] })).toEqual({ source: 'switch (k) {\n  case 2:\n    f()\n}\n', applied: [0], covered: [], clashed: [], broken: [1] })
  })

  it("moves an unwrapped block's lines out by its dedent", { meta: { steps: 80 } }, () => {
    const source = 'if (a) {\n  b()\n}\n'
    const fallen = [
      {
        edits: [
          { start: 0, end: 9, text: '' },
          { start: 15, end: 17, text: '' },
        ],
        dedents: [{ start: 8, end: 15, by: 2 }],
      },
    ]
    expect(collapsedOf({ path, source, fallen }).source).toBe('b()\n')
  })

  it("moves an unwrapped block's lines out by its dedent where lines end in a bare carriage return", { meta: { steps: 80 } }, () => {
    const source = 'if (a) {\r  b()\r}\r'
    const fallen = [
      {
        edits: [
          { start: 0, end: 9, text: '' },
          { start: 15, end: 17, text: '' },
        ],
        dedents: [{ start: 8, end: 15, by: 2 }],
      },
    ]
    expect(collapsedOf({ path, source, fallen }).source).toBe('b()\r')
  })

  it('drops an insertion inside text a kept crush replaced', { meta: { steps: 33 } }, () => {
    expect(collapsedOf({ path, source: 'abcde', fallen: [edit(0, 5, 'x'), edit(2, 2, 'y')] })).toEqual({ source: 'x', applied: [0], covered: [1], clashed: [], broken: [] })
  })

  it('applies an insertion at either edge of text a kept crush replaced, keeping it outside', { meta: { steps: 82 } }, () => {
    expect([collapsedOf({ path, source: 'abcdef', fallen: [edit(2, 5, 'X'), edit(2, 2, 'Y')] }).source, collapsedOf({ path, source: 'abcdef', fallen: [edit(2, 5, 'X'), edit(5, 5, 'Y')] }).source]).toEqual(['abYXf', 'abXYf'])
  })

  it('applies crushes of one width in the order they start', { meta: { steps: 44 } }, () => {
    expect(collapsedOf({ path, source: 'abcdef', fallen: [edit(4, 5, 'B'), edit(0, 1, 'A')] })).toEqual({ source: 'AbcdBf', applied: [1, 0], covered: [], clashed: [], broken: [] })
  })

  it('measures a crush by the reach of all its edits, so one spread wide goes before a narrower one', { meta: { steps: 62 } }, () => {
    const spread = {
      edits: [
        { start: 0, end: 1, text: 'A' },
        { start: 9, end: 10, text: 'J' },
      ],
      dedents: [],
    }
    expect(collapsedOf({ path, source: 'abcdefghij', fallen: [edit(3, 6, 'D'), spread] })).toEqual({ source: 'AbcDghiJ', applied: [1, 0], covered: [], clashed: [], broken: [] })
  })

  it('moves out a last line that ends the source without a line break', { meta: { steps: 43 } }, () => {
    expect(collapsedOf({ path, source: 'x\n  y', fallen: [{ edits: [{ start: 0, end: 1, text: 'z' }], dedents: [{ start: 1, end: 6, by: 2 }] }] }).source).toBe('z\ny')
  })

  it('moves out only the lines starting strictly inside a dedent', { meta: { steps: 57 } }, () => {
    const fallen = [{ edits: [{ start: 0, end: 1, text: 'z' }], dedents: [{ start: 2, end: 9, by: 2 }] }]
    expect(collapsedOf({ path, source: 'x\n  a\n  b\n  c', fallen }).source).toBe('z\n  a\nb\n  c')
  })

  it('moves out a line another crush adds inside a dedent, with the lines around it', { meta: { steps: 130 } }, () => {
    const source = 'if (a) {\n  b()\n}\n'
    const unwrap = {
      edits: [
        { start: 0, end: 9, text: '' },
        { start: 15, end: 17, text: '' },
      ],
      dedents: [{ start: 8, end: 15, by: 2 }],
    }
    expect(collapsedOf({ path, source, fallen: [unwrap, edit(9, 9, '  c()\n')] }).source).toBe('c()\nb()\n')
  })

  it('refuses an edit spanning an insertion a kept crush made inside it', { meta: { steps: 63 } }, () => {
    const marks = {
      edits: [
        { start: 0, end: 0, text: 'q' },
        { start: 5, end: 5, text: 'r' },
        { start: 10, end: 10, text: 's' },
      ],
      dedents: [],
    }
    expect(collapsedOf({ path, source: 'abcdefghij', fallen: [marks, edit(3, 7, 'X')] })).toEqual({ source: 'qabcderfghijs', applied: [0], covered: [], clashed: [1], broken: [] })
  })

  it("drops an edit starting where a kept crush's edit starts and ending inside it", { meta: { steps: 31 } }, () => {
    expect(collapsedOf({ path, source: 'abcdef', fallen: [edit(2, 5, 'X'), edit(2, 3, 'Y')] })).toEqual({ source: 'abXf', applied: [0], covered: [1], clashed: [], broken: [] })
  })

  it("refuses a crush with one edit inside a kept crush's text and another outside it", { meta: { steps: 37 } }, () => {
    const split = {
      edits: [
        { start: 1, end: 2, text: 'a' },
        { start: 9, end: 10, text: 'b' },
      ],
      dedents: [],
    }
    expect(collapsedOf({ path, source: 'abcdefghij', fallen: [edit(0, 9, 'X'), split] })).toEqual({ source: 'Xj', applied: [0], covered: [], clashed: [1], broken: [] })
  })

  it('leaves a line starting just where a dedent ends', { meta: { steps: 51 } }, () => {
    const fallen = [{ edits: [{ start: 0, end: 1, text: 'z' }], dedents: [{ start: 1, end: 6, by: 2 }] }]
    expect(collapsedOf({ path, source: 'x\n  a\n  b', fallen }).source).toBe('z\na\n  b')
  })

  it('applies an edit ending just where a kept crush inserts', { meta: { steps: 78 } }, () => {
    const marks = {
      edits: [
        { start: 0, end: 0, text: 'q' },
        { start: 5, end: 5, text: 'r' },
        { start: 10, end: 10, text: 's' },
      ],
      dedents: [],
    }
    expect(collapsedOf({ path, source: 'abcdefghij', fallen: [marks, edit(3, 5, 'X')] })).toEqual({ source: 'qabcXrfghijs', applied: [0, 1], covered: [], clashed: [], broken: [] })
  })

  it("refuses an edit starting before a kept crush's edit and ending inside it", { meta: { steps: 31 } }, () => {
    expect(collapsedOf({ path, source: 'abcdef', fallen: [edit(2, 5, 'X'), edit(1, 3, 'Y')] })).toEqual({ source: 'abXf', applied: [0], covered: [], clashed: [1], broken: [] })
  })

  it('applies the wider of two crushes first even when it starts later', { meta: { steps: 31 } }, () => {
    expect(collapsedOf({ path, source: 'abcdef', fallen: [edit(0, 2, 'A'), edit(1, 5, 'B')] })).toEqual({ source: 'aBf', applied: [1], covered: [], clashed: [0], broken: [] })
  })

  it('moves out a line shallower than its dedent only as far as its indentation', { meta: { steps: 43 } }, () => {
    expect(collapsedOf({ path, source: 'x\n a', fallen: [{ edits: [{ start: 0, end: 1, text: 'z' }], dedents: [{ start: 1, end: 4, by: 2 }] }] }).source).toBe('z\na')
  })

  it('starts a line only after a line break', { meta: { steps: 17 } }, () => {
    expect(collapsedOf({ path, source: 'x  +a', fallen: [{ edits: [{ start: 0, end: 1, text: 'z' }], dedents: [{ start: 0, end: 5, by: 2 }] }] }).source).toBe('z  +a')
  })

  it('keeps the indentation of a line whose indentation a kept edit changes', { meta: { steps: 48 } }, () => {
    const fallen = [
      {
        edits: [
          { start: 0, end: 1, text: 'z' },
          { start: 3, end: 4, text: 'Q' },
        ],
        dedents: [{ start: 1, end: 6, by: 2 }],
      },
    ]
    expect(collapsedOf({ path, source: 'x\n  ab', fallen }).source).toBe('z\n Qab')
  })

  it('keeps the text a replacement inside a dedent leaves, moving out only added lines', { meta: { steps: 126 } }, () => {
    const source = 'if (a) {\n  b()\n}\n'
    const unwrap = {
      edits: [
        { start: 0, end: 9, text: '' },
        { start: 15, end: 17, text: '' },
      ],
      dedents: [{ start: 8, end: 15, by: 2 }],
    }
    expect(collapsedOf({ path, source, fallen: [unwrap, edit(11, 14, '  c')] }).source).toBe('  c\n')
  })

  it('keeps the spaces an insertion adds inside a line', { meta: { steps: 124 } }, () => {
    const source = 'if (a) {\n  b()\n}\n'
    const unwrap = {
      edits: [
        { start: 0, end: 9, text: '' },
        { start: 15, end: 17, text: '' },
      ],
      dedents: [{ start: 8, end: 15, by: 2 }],
    }
    expect(collapsedOf({ path, source, fallen: [unwrap, edit(12, 12, '  +y')] }).source).toBe('b  +y()\n')
  })

  it('keeps the text a replacement leaves at the start of a line inside a dedent', { meta: { steps: 112 } }, () => {
    const source = 'if (a) {\n  b()\n}\n'
    const unwrap = {
      edits: [
        { start: 0, end: 9, text: '' },
        { start: 15, end: 17, text: '' },
      ],
      dedents: [{ start: 8, end: 15, by: 2 }],
    }
    expect(collapsedOf({ path, source, fallen: [unwrap, edit(9, 14, '  c()')] }).source).toBe('  c()\n')
  })

  it("drops a crush whose edit sits inside any one of a kept crush's edits", { meta: { steps: 38 } }, () => {
    const kept = {
      edits: [
        { start: 0, end: 3, text: 'X' },
        { start: 6, end: 9, text: 'Y' },
      ],
      dedents: [],
    }
    expect(collapsedOf({ path, source: 'abcdefghij', fallen: [kept, edit(1, 2, 'z')] })).toEqual({ source: 'XdefYj', applied: [0], covered: [1], clashed: [], broken: [] })
  })

  it('applies a crush after one backed off when it parses with those kept before it', { meta: { steps: 152 } }, () => {
    const source = 'switch (k) {\n  case 1:\n  case 2:\n    f()\n}\n'
    expect(collapsedOf({ path, source, fallen: [edit(13, 23, ''), edit(25, 32, ''), edit(37, 38, 'g')] })).toEqual({ source: 'switch (k) {\n  case 2:\n    g()\n}\n', applied: [0, 2], covered: [], clashed: [], broken: [1] })
  })

  it('applies the first of two crushes on one span and drops the second with it', { meta: { steps: 33 } }, () => {
    expect(collapsedOf({ path, source: 'abc', fallen: [edit(0, 1, 'A'), edit(0, 1, 'B')] })).toEqual({ source: 'Abc', applied: [0], covered: [1], clashed: [], broken: [] })
  })
})
