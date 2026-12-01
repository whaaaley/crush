import { describe, expect, it } from 'vite-plus/test'
import { removalsOf } from './crush.testing.ts'
import { forceFork } from './force-fork.crush.ts'

describe('forceFork', () => {
  describe(
    'testFold',
    {
      meta: {
        justifies: [
          {
            id: 'behavior|src/crushes/force-fork.crush.ts|testFold|0|null',
            basis: '218b8379b65d876d892ff9d6d5d61564ed5ad8e38c6f59275b9d26325507f53b',
            reason: 'no change: its one caller spreads the result into a site, and spreading `true` adds no field, as spreading null adds none',
          },
        ],
      },
    },
    () => {
      it('removes a while forced never to run, and forces one always to run as written true', { meta: { steps: 4342 } }, () => {
        expect(removalsOf(forceFork, 'const f = (n: number) => {\n  while (n > 0) n--\n  return n\n}\n')).toEqual([
          'false: const f = (n: number) => {\n  while (true) n--\n  return n\n}\n',
          'true: const f = (n: number) => {\n  return n\n}\n',
        ])
      })
    },
  )

  it('removes a guard whole when its taken side goes, and leaves only what it returns when the other goes', { meta: { steps: 4742 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: number[]) => {\n  if (!a.length) return 0\n  return a.length\n}\n')).toEqual([
      'false: const f = (a: number[]) => {\n  return 0\n}\n',
      'true: const f = (a: number[]) => {\n  return a.length\n}\n',
    ])
  })

  it('writes a logical assignment plain at its operator, past one a comment before it writes', { meta: { steps: 4358 } }, () => {
    expect(removalsOf(forceFork, 'const f = (o: { a?: number }) => {\n  o.a /* ||= */ ||= 1\n  return o\n}\n')).toEqual([
      'false: const f = (o: { a?: number }) => {\n  return o\n}\n',
      'true: const f = (o: { a?: number }) => {\n  o.a /* ||= */ = 1\n  return o\n}\n',
    ])
  })

  it('removes a statement with its own line where lines end in a carriage return and line feed', { meta: { steps: 3812 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\r\n  if (a) g()\r\n  return 1\r\n}\r\n')).toEqual([
      'false: const f = (a: boolean) => {\r\n  g()\r\n  return 1\r\n}\r\n',
      'true: const f = (a: boolean) => {\r\n  return 1\r\n}\r\n',
    ])
  })

  it('keeps the other branch of an if with an else', { meta: { steps: 4242 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) {\n    return 1\n  } else {\n    return 2\n  }\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  return 1\n}\n',
      'true: const f = (a: boolean) => {\n  return 2\n}\n',
    ])
  })

  it('keeps one arm of a ternary, dropping the parentheses that only grouped it', { meta: { steps: 2785 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => (a ? 1 : 2)\n')).toEqual(['false: const f = (a: boolean) => 1\n', 'true: const f = (a: boolean) => 2\n'])
  })

  it('keeps a called branch from binding `this` to its object, as the ternary never did', { meta: { steps: 4456 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, o: O) => (a ? o.f : o.g)()\n')).toEqual(['false: const f = (a: boolean, o: O) => (0, o.f)()\n', 'true: const f = (a: boolean, o: O) => (0, o.g)()\n'])
  })

  it('opens a kept branch with a semicolon where it would continue the line above', { meta: { steps: 8160 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: number, b: number) => {\n  const lo = 0\n  if (a > b) [a, b] = [b, a]\n  return [a, b, lo]\n}\n')).toEqual([
      'false: const f = (a: number, b: number) => {\n  const lo = 0\n  ;[a, b] = [b, a]\n  return [a, b, lo]\n}\n',
      'true: const f = (a: number, b: number) => {\n  const lo = 0\n  return [a, b, lo]\n}\n',
    ])
  })

  it('opens a sequence it leaves as a statement with a semicolon', { meta: { steps: 6991 } }, () => {
    expect(removalsOf(forceFork, 'const f = (o: Run) => {\n  const n = o.size\n  o.check() && o.run()\n  return n\n}\n')).toEqual([
      'false: const f = (o: Run) => {\n  const n = o.size\n  ;(o.check(), o.run())\n  return n\n}\n',
      'true: const f = (o: Run) => {\n  const n = o.size\n  o.check()\n  return n\n}\n',
    ])
  })

  it('keeps a branch in its parentheses whole when a comment sits inside them', { meta: { steps: 5451 } }, () => {
    expect(removalsOf(forceFork, 'const f = (c: boolean, x: number, y: number) => {\n  const v = c ? (x /* note */) : y\n  return v\n}\n')).toEqual([
      'false: const f = (c: boolean, x: number, y: number) => {\n  const v = (x /* note */)\n  return v\n}\n',
      'true: const f = (c: boolean, x: number, y: number) => {\n  const v = y\n  return v\n}\n',
    ])
  })

  it('keeps the right side in its parentheses whole when a comment opens them', { meta: { steps: 5477 } }, () => {
    expect(removalsOf(forceFork, 'const f = (c: boolean, x: number) => {\n  const v = c && (\n    // why\n    x + 1\n  )\n  return v\n}\n')).toEqual([
      'false: const f = (c: boolean, x: number) => {\n  const v = (\n    // why\n    x + 1\n  )\n  return v\n}\n',
      'true: const f = (c: boolean, x: number) => {\n  const v = c\n  return v\n}\n',
    ])
  })

  it('keeps the braces of a block declaring a resource, which unwrapping would dispose later', { meta: { steps: 6361 } }, () => {
    expect(removalsOf(forceFork, 'const f = (c: boolean) => {\n  if (c) {\n    using r = open()\n    work(r)\n  }\n  after()\n}\n')).toEqual([
      'false: const f = (c: boolean) => {\n  {\n    using r = open()\n    work(r)\n  }\n  after()\n}\n',
      'true: const f = (c: boolean) => {\n  after()\n}\n',
    ])
  })

  it('removes a ?? by presence, keeping the fallback when the left side goes and the left alone when the fallback does', { meta: { steps: 3153 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: number | null, b: number) => a ?? b\n')).toEqual(['false: const f = (a: number | null, b: number) => a\n', 'true: const f = (a: number | null, b: number) => b\n'])
  })

  it('never writes an &&= without its true side, leaving nothing of a plain target, and always writes it without its false side', { meta: { steps: 3895 } }, () => {
    expect(removalsOf(forceFork, 'const f = (x: number, y: number) => {\n  x &&= y\n  return x\n}\n')).toEqual([
      'false: const f = (x: number, y: number) => {\n  x = y\n  return x\n}\n',
      'true: const f = (x: number, y: number) => {\n  return x\n}\n',
    ])
  })

  it('offers nothing for a while (true), which loops on purpose', { meta: { steps: 3429 } }, () => {
    expect(removalsOf(forceFork, 'const f = (g: () => void) => {\n  while (true) g()\n}\n')).toEqual([])
  })

  it('offers only the removal forcing a test written as true false', { meta: { steps: 3433 } }, () => {
    expect(removalsOf(forceFork, 'const f = (g: () => void) => {\n  if (true) g()\n}\n')).toEqual(['true: const f = (g: () => void) => {\n}\n'])
  })

  it('keeps the statements after a kept exit when a function declared after them is hoisted above it', { meta: { steps: 5369 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) return 1\n  return g()\n  function g() { return 2 }\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  return 1\n  return g()\n  function g() { return 2 }\n}\n',
      'true: const f = (a: boolean) => {\n  return g()\n  function g() { return 2 }\n}\n',
    ])
  })

  it('keeps the statements after a kept exit when a var nested after them is hoisted above it', { meta: { steps: 6391 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, b: boolean) => {\n  if (a) return v\n  if (b) { var v = 2 }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean, b: boolean) => {\n  if (a) return v\n  var v = 2\n  return 0\n}\n',
      'false: const f = (a: boolean, b: boolean) => {\n  return v\n  if (b) { var v = 2 }\n  return 0\n}\n',
      'true: const f = (a: boolean, b: boolean) => {\n  if (a) return v\n  return 0\n}\n',
      'true: const f = (a: boolean, b: boolean) => {\n  if (b) { var v = 2 }\n  return 0\n}\n',
    ])
  })

  it('keeps the braces of a kept block declaring a name its function writes elsewhere', { meta: { steps: 7464 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  const x = 1\n  if (a) {\n    const x = 2\n    g(x)\n  }\n  return x\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  const x = 1\n  {\n    const x = 2\n    g(x)\n  }\n  return x\n}\n',
      'true: const f = (a: boolean) => {\n  const x = 1\n  return x\n}\n',
    ])
  })

  it('unwraps a kept block whose names nothing else writes, moving its lines out one level', { meta: { steps: 6226 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) {\n    const y = 2\n    g(y)\n  }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  const y = 2\n  g(y)\n  return 0\n}\n',
      'true: const f = (a: boolean) => {\n  return 0\n}\n',
    ])
  })

  it('leaves a kept block on the line of its if unmoved, as nothing sits deeper', { meta: { steps: 4128 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) { g() }\n  return 0\n}\n')).toEqual(['false: const f = (a: boolean) => {\n  g()\n  return 0\n}\n', 'true: const f = (a: boolean) => {\n  return 0\n}\n'])
  })

  it('leaves the lines of a template literal inside a kept block where they are, since they are part of its string', { meta: { steps: 4823 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) {\n    g(`x\n    y`)\n  }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  g(`x\n    y`)\n  return 0\n}\n',
      'true: const f = (a: boolean) => {\n  return 0\n}\n',
    ])
  })

  it('closes a kept head at its last parenthesis, past a comment that holds one', { meta: { steps: 3812 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) /* (x) */ g()\n  return 0\n}\n')).toEqual(['false: const f = (a: boolean) => {\n  g()\n  return 0\n}\n', 'true: const f = (a: boolean) => {\n  return 0\n}\n'])
  })

  it('wraps a kept object arm in parentheses where it would open a statement', { meta: { steps: 4243 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  a ? { x: 1 }.x : 2\n}\n')).toEqual(['false: const f = (a: boolean) => {\n  ;({ x: 1 }.x)\n}\n', 'true: const f = (a: boolean) => {\n  2\n}\n'])
  })

  it('wraps a kept object arm in parentheses where it would open an arrow body as a block', { meta: { steps: 4089 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => a ? { x: 1 } : { x: 2 }\n')).toEqual(['false: const f = (a: boolean) => ({ x: 1 })\n', 'true: const f = (a: boolean) => ({ x: 2 })\n'])
  })

  it('keeps the parentheses around a kept arm that only grouped it when what stays is no plain value', { meta: { steps: 4421 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, b: number) => 1 + (a ? b * 2 : 3)\n')).toEqual(['false: const f = (a: boolean, b: number) => 1 + (b * 2)\n', 'true: const f = (a: boolean, b: number) => 1 + 3\n'])
  })

  it('keeps a tagged template unbound from its object when a ternary arm is its tag', { meta: { steps: 4871 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, o: O) => (a ? o.f : o.g)`x`\n')).toEqual(['false: const f = (a: boolean, o: O) => (0, o.f)`x`\n', 'true: const f = (a: boolean, o: O) => (0, o.g)`x`\n'])
  })

  it('removes an else if with its else, and keeps the if before it', { meta: { steps: 5874 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, b: boolean) => {\n  if (a) g()\n  else if (b) h()\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean, b: boolean) => {\n  g()\n  return 0\n}\n',
      'false: const f = (a: boolean, b: boolean) => {\n  if (a) g()\n  else h()\n  return 0\n}\n',
      'true: const f = (a: boolean, b: boolean) => {\n  if (a) g()\n  return 0\n}\n',
      'true: const f = (a: boolean, b: boolean) => {\n  if (b) h()\n  return 0\n}\n',
    ])
  })

  it('leaves an empty block where the grammar needs a statement', { meta: { steps: 5485 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, n: number) => {\n  while (n > 0) if (a) n--\n  return n\n}\n').filter((each) => each.includes('{}'))).toEqual([
      'true: const f = (a: boolean, n: number) => {\n  while (n > 0) {}\n  return n\n}\n',
    ])
  })

  it('removes a statement from a class static block as from any list', { meta: { steps: 4881 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  class C {\n    static {\n      if (a) g()\n    }\n  }\n  return C\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  class C {\n    static {\n      g()\n    }\n  }\n  return C\n}\n',
      'true: const f = (a: boolean) => {\n  class C {\n    static {\n    }\n  }\n  return C\n}\n',
    ])
  })

  it('removes a statement from a switch case as from any list', { meta: { steps: 6089 } }, () => {
    expect(removalsOf(forceFork, 'const f = (x: number, a: boolean) => {\n  switch (x) {\n    case 1:\n      if (a) g()\n      return 1\n  }\n  return 0\n}\n')).toEqual([
      'false: const f = (x: number, a: boolean) => {\n  switch (x) {\n    case 1:\n      g()\n      return 1\n  }\n  return 0\n}\n',
      'true: const f = (x: number, a: boolean) => {\n  switch (x) {\n    case 1:\n      return 1\n  }\n  return 0\n}\n',
    ])
  })

  it('removes an if whose kept block is empty, as nothing of it is left', { meta: { steps: 3187 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) {}\n  return 0\n}\n')).toEqual(['false: const f = (a: boolean) => {\n  return 0\n}\n', 'true: const f = (a: boolean) => {\n  return 0\n}\n'])
  })

  it('keeps the braces of a kept block declaring a function its function names elsewhere', { meta: { steps: 6843 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  const g = 1\n  if (a) {\n    function g() {}\n    h(g)\n  }\n  return g\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  const g = 1\n  {\n    function g() {}\n    h(g)\n  }\n  return g\n}\n',
      'true: const f = (a: boolean) => {\n  const g = 1\n  return g\n}\n',
    ])
  })

  it('keeps the braces of a kept block destructuring a name its function names elsewhere', { meta: { steps: 9234 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, o: O) => {\n  const y = 1\n  if (a) {\n    const { y } = o\n    h(y)\n  }\n  return y\n}\n')).toEqual([
      'false: const f = (a: boolean, o: O) => {\n  const y = 1\n  {\n    const { y } = o\n    h(y)\n  }\n  return y\n}\n',
      'true: const f = (a: boolean, o: O) => {\n  const y = 1\n  return y\n}\n',
    ])
  })

  it('unwraps a kept block whose destructuring only reads a default from a name used elsewhere', { meta: { steps: 9390 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, o: O, z: number) => {\n  if (a) {\n    const { y = z } = o\n    h(y)\n  }\n  return z\n}\n')).toEqual([
      'false: const f = (a: boolean, o: O, z: number) => {\n  const { y = z } = o\n  h(y)\n  return z\n}\n',
      'true: const f = (a: boolean, o: O, z: number) => {\n  return z\n}\n',
    ])
  })

  it('drops the parentheses that only grouped a returned arm', { meta: { steps: 3293 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  return (a ? 1 : 2)\n}\n')).toEqual(['false: const f = (a: boolean) => {\n  return 1\n}\n', 'true: const f = (a: boolean) => {\n  return 2\n}\n'])
  })

  it('drops the parentheses that only grouped an arm in a list, a property or a template', { meta: { steps: 6969 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => [(a ? 1 : 2), { k: (a ? 3 : 4) }, `${(a ? 5 : 6)}`]\n')).toEqual([
      'false: const f = (a: boolean) => [(a ? 1 : 2), { k: (a ? 3 : 4) }, `${5}`]\n',
      'false: const f = (a: boolean) => [(a ? 1 : 2), { k: 3 }, `${(a ? 5 : 6)}`]\n',
      'false: const f = (a: boolean) => [1, { k: (a ? 3 : 4) }, `${(a ? 5 : 6)}`]\n',
      'true: const f = (a: boolean) => [(a ? 1 : 2), { k: (a ? 3 : 4) }, `${6}`]\n',
      'true: const f = (a: boolean) => [(a ? 1 : 2), { k: 4 }, `${(a ? 5 : 6)}`]\n',
      'true: const f = (a: boolean) => [2, { k: (a ? 3 : 4) }, `${(a ? 5 : 6)}`]\n',
    ])
  })

  it('drops the parentheses that only grouped an arm on either side of an operator or an assignment', { meta: { steps: 6271 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, n: number) => {\n  n = (a ? 1 : 2) + (a ? 3 : 4)\n  return n\n}\n')).toEqual([
      'false: const f = (a: boolean, n: number) => {\n  n = (a ? 1 : 2) + 3\n  return n\n}\n',
      'false: const f = (a: boolean, n: number) => {\n  n = 1 + (a ? 3 : 4)\n  return n\n}\n',
      'true: const f = (a: boolean, n: number) => {\n  n = (a ? 1 : 2) + 4\n  return n\n}\n',
      'true: const f = (a: boolean, n: number) => {\n  n = 2 + (a ? 3 : 4)\n  return n\n}\n',
    ])
  })

  it('leaves a called arm that is a plain name as it is, since it binds no this', { meta: { steps: 4255 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, g: G, h: G) => (a ? g : h)()\n')).toEqual(['false: const f = (a: boolean, g: G, h: G) => (g)()\n', 'true: const f = (a: boolean, g: G, h: G) => (h)()\n'])
  })

  it('keeps the statements after a kept exit when a var follows directly, hoisted above it', { meta: { steps: 4772 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) return v\n  var v = 2\n  return v\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  return v\n  var v = 2\n  return v\n}\n',
      'true: const f = (a: boolean) => {\n  var v = 2\n  return v\n}\n',
    ])
  })

  it('drops the statements after a kept exit when what follows is a let, which no earlier code can read', { meta: { steps: 4788 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) return 1\n  let v = 2\n  return v\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  return 1\n}\n',
      'true: const f = (a: boolean) => {\n  let v = 2\n  return v\n}\n',
    ])
  })

  it('leaves the lines of a kept block opened on its if line where they are', { meta: { steps: 5006 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) { g()\n    h() }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  g()\n    h()\n  return 0\n}\n',
      'true: const f = (a: boolean) => {\n  return 0\n}\n',
    ])
  })

  it('leaves the lines of a kept block shallower than its if where they are', { meta: { steps: 4999 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n    if (a) {\n  g()\n  h()\n    }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n    g()\n  h()\n  return 0\n}\n',
      'true: const f = (a: boolean) => {\n  return 0\n}\n',
    ])
  })

  it('moves out the lines between two template literals in a kept block, and none inside either', { meta: { steps: 7372 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  if (a) {\n    g(`x\n    y`)\n    h()\n    g(`z\n    w`)\n  }\n  return 0\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  g(`x\n    y`)\n  h()\n  g(`z\n    w`)\n  return 0\n}\n',
      'true: const f = (a: boolean) => {\n  return 0\n}\n',
    ])
  })

  it('keeps only the right side after a literal left side, which does nothing', { meta: { steps: 2502 } }, () => {
    expect(removalsOf(forceFork, 'const f = (b: number) => 0 || b\n')).toEqual(['false: const f = (b: number) => 0\n', 'true: const f = (b: number) => b\n'])
  })

  it('keeps a left side that does work in a sequence before the right it always runs', { meta: { steps: 3599 } }, () => {
    expect(removalsOf(forceFork, 'const f = (g: () => number, b: number) => g() || b\n')).toEqual(['false: const f = (g: () => number, b: number) => g()\n', 'true: const f = (g: () => number, b: number) => (g(), b)\n'])
  })

  it('keeps a logical assignment target that does work when it never writes', { meta: { steps: 5046 } }, () => {
    expect(removalsOf(forceFork, 'const f = (o: O, g: () => string, y: number) => {\n  o[g()] &&= y\n}\n')).toEqual([
      'false: const f = (o: O, g: () => string, y: number) => {\n  o[g()] = y\n}\n',
      'true: const f = (o: O, g: () => string, y: number) => {\n  o[g()]\n}\n',
    ])
  })

  it('keeps a logical assignment target that is no statement of its own when it never writes', { meta: { steps: 4560 } }, () => {
    expect(removalsOf(forceFork, 'const f = (x: number, y: number) => {\n  const v = (x &&= y)\n  return v\n}\n')).toEqual([
      'false: const f = (x: number, y: number) => {\n  const v = (x = y)\n  return v\n}\n',
      'true: const f = (x: number, y: number) => {\n  const v = (x)\n  return v\n}\n',
    ])
  })

  it("keeps each arm in its own parentheses, looking for the consequent's after the test and the alternate's after the consequent", { meta: { steps: 5449 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, x: number, y: number) => {\n  const v = a ? (x) : (y)\n  return v\n}\n')).toEqual([
      'false: const f = (a: boolean, x: number, y: number) => {\n  const v = (x)\n  return v\n}\n',
      'true: const f = (a: boolean, x: number, y: number) => {\n  const v = (y)\n  return v\n}\n',
    ])
  })

  it('keeps the braces of a kept block declaring a class its function names elsewhere', { meta: { steps: 6868 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  const C = 1\n  if (a) {\n    class C {}\n    g(C)\n  }\n  return C\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  const C = 1\n  {\n    class C {}\n    g(C)\n  }\n  return C\n}\n',
      'true: const f = (a: boolean) => {\n  const C = 1\n  return C\n}\n',
    ])
  })

  it('leaves a member arm no call or tag reads as it is, since only a call binds this', { meta: { steps: 4162 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, o: O) => a ? o.f : o.g\n')).toEqual(['false: const f = (a: boolean, o: O) => o.f\n', 'true: const f = (a: boolean, o: O) => o.g\n'])
  })

  it('drops the parentheses that only grouped a short-circuit, keeping either plain side', { meta: { steps: 4683 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: number, b: number) => {\n  const x = (a && b)\n  return x\n}\n')).toEqual([
      'false: const f = (a: number, b: number) => {\n  const x = b\n  return x\n}\n',
      'true: const f = (a: number, b: number) => {\n  const x = a\n  return x\n}\n',
    ])
  })

  it('keeps the parentheses around a short-circuit side that is no plain value, and drops them around one that is', { meta: { steps: 5311 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: number, b: number) => {\n  const x = (a && b + 1)\n  return x\n}\n')).toEqual([
      'false: const f = (a: number, b: number) => {\n  const x = (b + 1)\n  return x\n}\n',
      'true: const f = (a: number, b: number) => {\n  const x = a\n  return x\n}\n',
    ])
  })

  it('opens a right side it leaves as a statement with a semicolon where it would continue the line above', { meta: { steps: 6062 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, g: G) => {\n  const n = 1\n  a && [n].forEach(g)\n}\n')).toEqual([
      'false: const f = (a: boolean, g: G) => {\n  const n = 1\n  ;[n].forEach(g)\n}\n',
      'true: const f = (a: boolean, g: G) => {\n  const n = 1\n  a\n}\n',
    ])
  })

  it('leaves an empty block for an if removed from the consequent of another', { meta: { steps: 4989 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean, c: boolean) => {\n  if (c) if (a) g()\n  return 0\n}\n').filter((each) => each.includes('{}'))).toEqual([
      'true: const f = (a: boolean, c: boolean) => {\n  if (c) {}\n  return 0\n}\n',
    ])
  })

  it('unwraps a kept block whose only clashing name is a var of a function nested in it', { meta: { steps: 10217 } }, () => {
    expect(removalsOf(forceFork, 'const f = (a: boolean) => {\n  let x = 1\n  if (a) {\n    const g = () => { var x = 2; return x }\n    h(g)\n  }\n  return x\n}\n')).toEqual([
      'false: const f = (a: boolean) => {\n  let x = 1\n  const g = () => { var x = 2; return x }\n  h(g)\n  return x\n}\n',
      'true: const f = (a: boolean) => {\n  let x = 1\n  return x\n}\n',
    ])
  })
})
