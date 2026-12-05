import { describe, expect, it } from 'vite-plus/test'
import { parse } from '../../utils/ast.ts'
import { dataOf } from '../../utils/safe.testing.ts'
import { scanOf } from './file.testing.ts'
import { decodeReachKey } from './keys.ts'
import { type SymbolNode, fileSymbolsOf, fileTreeOf, type Target } from './file.ts'

// A key as its kind and its name or offset, as `binding:6`, the path left out since every case reads one file.
const shortOf = (key: string): string => {
  const [kind, , at] = decodeReachKey(key) ?? []
  return at === undefined ? String(kind) : `${kind}:${at}`
}

const nodeOf = (node: SymbolNode): string => {
  const head = `${shortOf(node.key)} ${node.name} line ${node.line}`
  if (node.kind === 'file') return `${head} ${node.parsed ? 'parsed' : 'unparsed'}`
  if (node.kind === 'export') return `${head} binding ${node.bindings.length ? node.bindings.map(shortOf).join('+') : '-'}${node.isOwn ? '' : ' passed'}`
  if (node.kind === 'binding') return `${head} in ${shortOf(node.owner)}${node.isPattern ? ' pattern' : ''}${node.alongside.length ? ` with ${node.alongside.join('+')}` : ''}`
  return node.kind === 'function' ? `${head} in ${shortOf(node.owner)}` : head
}

const targetOf = (to: Target): string => {
  if ('key' in to) return shortOf(to.key)
  return 'namespace' in to ? `${to.specifier} *` : `${to.specifier} ${to.name ?? '(file)'}`
}

// One file's graph, every node and every edge in the order the file names them.
const graphOf = (source: string): { nodes: string[]; edges: string[]; stars: string[]; globs: string[] } => {
  const parsed = dataOf(parse(source, 'm.ts'))
  const symbols = fileSymbolsOf('m.ts', source, fileTreeOf('m.ts', scanOf(parsed)))
  return {
    nodes: symbols.nodes.map(nodeOf),
    edges: symbols.edges.map(({ from, to }) => `${shortOf(from)} > ${targetOf(to)}`),
    stars: symbols.stars,
    globs: symbols.globs.map(({ from, patterns }) => `${shortOf(from)} ${patterns.join(' ')}`),
  }
}

describe('All File Graph Tests', () => {
  describe(
    'fileSymbolsOf',
    {
      meta: {
        justifies: [
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf|4|true',
            basis: '695b9b945e6a862acde25ca369a4bb515243bee3c13c5678ce28f1685bae5109',
            reason: "a target's namespace field is true by its type and read only by its presence, so another value would read the same",
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileWalkOf.enter|0|readTypes.has(node.type)',
            basis: 'e9abc733f5054beb860d5f71006bf9b6ceccedd6df13c8e436b28ec993f3dcf0',
            reason: 'the later pass over reads acts only on the kinds it names, so listing every node there would change no edge and the check only keeps the list short',
          },
          {
            id: 'behavior|src/graph/symbols/file.ts|fileSymbolsOf.scopedDeclarationOf|1|undefined',
            basis: '6851d4bd199bb58df159d696d2cfb312ca9bca869b85b9c388176c934b5e2fb7',
            reason: 'a read finding no namespace or enum in scope reaches no binding and no import whatever stands for none, so it adds no edge either way',
          },
          {
            id: "tell|src/graph/symbols/file.ts|fileSymbolsOf|0|[...bindingNodes].filter(([node]) => node.type === 'TSEnumDeclaration' %7C%7C node.type === 'TSModuleDeclaration')",
            basis: 'bcbd3171b44b719c6923fb8bf549c8f68e1c42e3486439a1ec80654a48d06772',
            reason: 'only a file declaring a namespace or enum of a name needs the walk for it, so the check spares walks that would find nothing and changes no answer',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf|0|node.type === 'TSEnumDeclaration' %7C%7C node.type === 'TSModuleDeclaration'",
            basis: '38fb700021b190ab8bed1eff11a2ffb1270651ab4b149b651b22cbbccef6f793',
            reason: 'only a file declaring a namespace or enum of a name needs the walk for it, so the check spares walks that would find nothing and changes no answer',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf.scopedDeclarationOf|1|!scopedNames.has(name)',
            basis: 'c256e03411e1ee5045240479c41a419ba16605e67a4a33fe6b6f524126933651',
            reason: 'only a file declaring a namespace or enum of a name needs the walk for it, so the check spares walks that would find nothing and changes no answer',
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf.scopedDeclarationOf|0|[]',
            basis: '104ba9bab9828a5d09c33901ffabf130453e10432c4f2b2fa0c83e33b9c4f2b0',
            reason: 'a node that is no block or switch case holds no statements, and a stray entry in their place is no namespace or enum, so the walk finds nothing more',
          },
          {
            id: 'behavior|src/graph/symbols/file.ts|fileSymbolsOf.scopedDeclarationOf|0|undefined',
            basis: 'c233098dce689e8a181e6a3353396688f13aeba950ca009bfbca93c3e1bb57ec',
            reason: 'a read finding no namespace or enum in scope, as of a built-in global, reaches no binding and no import whatever stands for none, so it adds no edge either way',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf.isMerged|0|parent?.type === 'ExportNamedDeclaration'",
            basis: 'c9ad0c1253fa427d46e8a0d3f40b4aa1b5c7e72f8f58e96ab2b7d4ed43fec25a',
            reason: 'an export in a namespace body declares a member inside that namespace, whose own group is found first and holds every read the member makes, so grouping it without the program check changes no list',
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf.isMerged|0|parents.get(parent) === program',
            basis: '97ac0522a6ffed1094e20bd55980c6fcab2ae27c29852d79a6a997ec0469b302',
            reason: 'an export in a namespace body declares a member inside that namespace, whose own group is found first and holds every read the member makes, so grouping it without the program check changes no list',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf.isMerged|0|parents.get(parent) === program',
            basis: '3b203667974cc7b3bdacdb64c74e1e52fe99233cd939e7ce1c26172b153874a3',
            reason: 'an export in a namespace body declares a member inside that namespace, whose own group is found first and holds every read the member makes, so grouping it without the program check changes no list',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf.isMerged|0|?.',
            basis: 'c90bc497a579f6af76bf99317f95d0708514c2cdbb04cc85b05aa8edb0713139',
            reason: 'every declaration sits below the program, so its parent always exists and the optional chain only narrows the type',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf|1|!held',
            basis: 'dfa22c20b1f51a83451815b1ba47645760c65f68c75d06bb7b1879084ae22e5b',
            reason: 'a declaration with no binding has no names either, so the loop over its names exports nothing whether or not the check skips it',
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf.namesAt|0|[]',
            basis: '7dc94bafd70558190ad57400abe4c0acc9a265c5d185a7e1840b7010a4946adf',
            reason: 'a name no declaration spells is never read by a typeof, so a stray one changes nothing',
          },
          {
            id: "crush|src/graph/symbols/file.ts|namesOf|0|next.type === 'RestElement'",
            basis: '0b352085eb2578bc445328eae2ac59480ab55ed331cbd1305e6289a585ec4fdb',
            reason: 'any other node has no argument, which the node filter drops, so the kind check only narrows the type',
          },
          {
            id: "tell|src/graph/symbols/file.ts|holdsPattern|0|init.callee.type === 'Identifier'",
            basis: 'ae8d925dfea0b3b8d59a6f8d31982c7c8696d75c5000c246ea608549ee0e9cb9',
            reason: 'only an identifier callee carries a name, so another callee fails the name check as it fails this one, and this check only narrows the type',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf.targetOf|0|parent.left === read',
            basis: 'f8314aedadc467599c0c56a930d247c0cfc3c05dbcb83d545d8b1e4e23454d6f',
            reason: 'a read identifier under a qualified name is always its left, since the right is no read, so the position check only narrows the type',
          },
          {
            id: 'tell|src/graph/symbols/file.ts|nameOf|0|String(node.value)',
            basis: 'd2959245b392652533ba2d8c7b3a0dca665e8135cc510bda482e69f315c42d7d',
            reason: 'a specifier written as a string is a string literal, whose value is already a string, so the conversion changes nothing',
          },
          {
            id: 'same-result|src/graph/symbols/file.ts|fixedTextOf|0|!node',
            basis: '88f3988e770e2e3b55f0d25e50178a90c367c5cd7c9d59e7e0257dacc7633cbe',
            reason: 'a missing argument and an argument of another kind both give no text, so the early return only spares the checks after it',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fixedTextOf|0|node.type === 'Literal'",
            basis: 'c1b610122580f6338f64e5513719522192741b19c80931c2920bb3e04b7ecf8a',
            reason: 'among the expressions a specifier can be, only a string literal holds a string value, so the kind check and the value check agree',
          },
          {
            id: "same-result|src/graph/symbols/file.ts|fixedTextOf|0|node.type === 'Literal'",
            basis: '9b5425b9b59a5ada1b5ab77c1c6ee7aa7278d7a0f9fdecd6b50781fddb5e6863',
            reason: 'among the expressions a specifier can be, only a string literal holds a string value, so the kind check and the value check agree',
          },
          {
            id: "tell|src/graph/symbols/file.ts|fixedTextOf|0|''",
            basis: '88c0015b5ceb4faaaec51f14d95331faed2aee37392abfdbc98b2a129e2b3b9b',
            reason: 'a template with nothing substituted has exactly one part, and only a tagged template leaves a part uncooked, so the join and the raw text give the same text',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fixedTextOf|0|quasi.value.cooked',
            basis: '7d281370668a372539fe5670bce2f2dc74e7d0bcd787755cc0c044f11155bfa6',
            reason: 'a template with nothing substituted has exactly one part, and only a tagged template leaves a part uncooked, so the join and the raw text give the same text',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fixedTextOf|0|quasi.value.raw',
            basis: 'b53e69306855466c769bc98a9f1027bccf60b5267b0ad6a19f80a9d6af470b81',
            reason: 'a template with nothing substituted has exactly one part, and only a tagged template leaves a part uncooked, so the join and the raw text give the same text',
          },
          {
            id: "same-result|src/graph/symbols/file.ts|fixedTextOf|0|node.type === 'TemplateLiteral'",
            basis: 'ec1d51fdb9e30494b48de29aa854de2d79ce5fbd4dd156e337890872d7428426',
            reason: 'a template with nothing substituted has exactly one part, and only a tagged template leaves a part uncooked, so the join and the raw text give the same text',
          },
          {
            id: "crush|src/graph/symbols/file.ts|holdsPattern|0|init.callee.type === 'Identifier'",
            basis: '0ab311e47ad7c733d08177b32799cd264b33dd5d174ed17f3de566a42776656b',
            reason: 'only an identifier callee carries a name, so another callee fails the name check as it fails this one, and this check only narrows the type',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf.edge|0|'key' in to",
            basis: '9a43b94db0e7586261d00c3637d70234810a9325144754964d6fc4bc91e0e4a4',
            reason: 'an import target carries no key and never names the node it leaves, so the check only narrows the type',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf|0|?.',
            basis: 'aef711f0535be24438e8b81605bb63bb55d371abef2b991baa37c3970bf746ab',
            reason: 'a function always sits below the program, so it always has a parent',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf|1|?.',
            basis: '0489228254e881bc94be08f89be680990570bf70197c8c55a5c7484c850e7b3e',
            reason: 'a function always sits below the program, so it always has a parent',
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf|0|true',
            basis: 'cda54a274af8b1493ac5dc6c99e870d54e2436f6e8d918ecfc371427789f68b8',
            reason: "a target's namespace field is true by its type and read only by its presence, so another value would read the same",
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf|1|true',
            basis: '940b71f59e10c7e6e6b1f31e3f88df600639d85c10961fe641d0afbad43e39d9',
            reason: "a target's namespace field is true by its type and read only by its presence, so another value would read the same",
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf|2|true',
            basis: 'e7e0dff70c72541b2809f1f081462ff5a62bf9b27c87ef83ed88f73d8520062d',
            reason: "a target's namespace field is true by its type and read only by its presence, so another value would read the same",
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf|3|true',
            basis: '7ffbbb4460f004934d89b3019b63980b2a49d98629e32fbdfc3f25bbe44338a5',
            reason: "a target's namespace field is true by its type and read only by its presence, so another value would read the same",
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf.targetOf|1|!definition',
            basis: 'eb018ccdde473cf6fde0cd6055b33924891ba3e3d5e81fdf5932eb53ed714ebd',
            reason: 'a missing definition finds no binding and no import either, so the guard only lets the lookups take a node',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf.targetOf|0|parent?.type === 'MemberExpression'",
            basis: 'a5cf98c1b1eea57bb2f7507fa0ec97240fed3d09bb0711a0821bb1927be63366',
            reason: 'a read always has a parent, and only a member has an object and only a qualified name a left, so the kind check only narrows the type',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf.targetOf|0|?.',
            basis: '754e91845390b12fb9faeb973558018bc64d97e6f4809dca3569ad24259e8ddf',
            reason: 'a read always has a parent, and only a member has an object and only a qualified name a left, so the kind check only narrows the type',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf.targetOf|1|?.',
            basis: 'ca238d3887d99929e59a1b1579a217346698c6098336143f4a285d4857e485e9',
            reason: 'a read always has a parent, and only a member has an object and only a qualified name a left, so the kind check only narrows the type',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf.noteRead|0|definition',
            basis: 'bb1d787aac646892025bba8e60d1f6c679a3a8477176ffee07c23a8d062994fc',
            reason: 'a missing definition is no import either, so the guard only lets the lookup take a node',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf.valueHolderOf|0|assigned',
            basis: 'e878e52a9490d9e5593f91f9e9de846d15f7ef9275040121eb2110d86312f158',
            reason: 'a missing definition names no binding either, so the guard only lets the lookup take a node',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf|2|?.',
            basis: 'af20f4a2dcb478337f102b78bfef28100f370445e0b9f043d9841af93a55f750',
            reason: 'a read identifier always has a parent, so the optional chain never meets a missing one',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf|3|?.',
            basis: '1a11274abbe1e3bccffb8b248ed70e80eb868a2da48c70e3fae764c2d6397e98',
            reason: 'a read identifier always has a parent, so the optional chain never meets a missing one',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf|0|node.type === 'TSTypeReference'",
            basis: 'e9c8a6e8c1bc5a7f423cd3d262161d4cb7cf6d809f3f044f7d39ef04b70690b8',
            reason: 'only a type reference carries a type name, so any other node gives none either way',
          },
          {
            id: 'side|src/graph/symbols/file.ts|fileSymbolsOf|0|specifier',
            basis: '274eea32ee812666d5b1af1677de1d412bbef954809520a0c719aa71ada5cc27',
            reason: 'an import type takes only a string literal, so its text is always fixed',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf|0|node.callee.type === 'Identifier'",
            basis: 'ce2bb310d66a3f913dd9d4be46f3e01c22fb1cb64d6a8fcbc740f8e42239b776',
            reason: 'only an identifier callee carries a name, so another callee fails the name check as it fails this one, and this check only narrows the type',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf|0|imported',
            basis: '2e997f67e5f6b13f2ebc019dc42ac966f661a1ad61548b05abdadefa6fc216fd',
            reason: 'every specifier got a target above and only a named one has an import kind, so neither check sets one apart and both only narrow the type',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf|2|specifier.type === 'ImportSpecifier'",
            basis: 'ffa0468267019aa9f900acb09e19b300680e93d20411de05340443249e3b33da',
            reason: 'every specifier got a target above and only a named one has an import kind, so neither check sets one apart and both only narrow the type',
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf|4|[]',
            basis: 'ace4579e81842e34200f9175780351d2ccec3b06d502198a42064faa038e4414',
            reason: 'a missing declaration and one with no binding both export nothing, so the empty list only spares a lookup',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf|0|declaration',
            basis: '3490065d8ee2b6476fd7276a9e635ccd31694b18d0662352073237d10b68cb5a',
            reason: 'a missing declaration and one with no binding both export nothing, so the empty list only spares a lookup',
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf|0|offset >= node.start',
            basis: '9a971cb55338757b623768b31b6dab7a5d3b61364b7613f6426a2b7c17b85871',
            reason: 'a module-level binding starts at its keyword or its name, never at a read, so no read sits at its first offset',
          },
        ],
      },
    },
    () => {
      it('keeps a file that did not parse as one unparsed node', { meta: { steps: 1 } }, () => {
        expect(fileSymbolsOf('m.ts', '{', null)).toEqual({
          path: 'm.ts',
          nodes: [{ key: '["file","m.ts"]', file: 'm.ts', kind: 'file', name: 'm.ts', line: 1, parsed: false }],
          edges: [],
          stars: [],
          globs: [],
        })
      })

      it('reads an import, a namespace member, a module binding, a pattern and a callback inside a function', { meta: { steps: 3773 } }, () => {
        const source = "import { a } from './a.ts'\nimport * as ns from './n.ts'\nexport const f = () => a(ns.x)\nconst re = /x/\nfunction g() { return [1].map((v) => v) }\nexport default g"
        expect(graphOf(source)).toEqual({
          nodes: [
            'file m.ts line 1 parsed',
            'binding:69 f line 3 in file with a+ns',
            'binding:93 re line 4 in file pattern',
            'binding:102 g line 5 in file',
            'function:73  line 3 in file',
            'function:102  line 5 in file',
            'function:132  line 5 in function:102',
            'export:f f line 3 binding binding:69',
            'export:default default line 6 binding binding:102',
          ],
          edges: [
            'binding:69 > function:73',
            'binding:102 > function:102',
            'function:102 > function:132',
            'function:73 > ./a.ts a',
            'function:73 > ./n.ts x',
            'file > ./a.ts (file)',
            'file > ./n.ts (file)',
            'export:f > binding:69',
            'export:default > binding:102',
          ],
          stars: [],
          globs: [],
        })
      })

      it('walks an expression deeper than the call stack', { meta: { steps: 890601, stepsReason: 'a recursive walk survives a few thousand levels, so only a tree 10,000 deep proves the walk keeps its own stack' } }, () => {
        expect(graphOf(`export const deep = ${'!'.repeat(10_000)}a`).nodes).toEqual(['file m.ts line 1 parsed', 'binding:13 deep line 1 in file', 'export:deep deep line 1 binding binding:13'])
      })

      it('binds a function to a name only through a declaration or a plain declarator, reaching any other from the code holding it', { meta: { steps: 2275 } }, () => {
        const { edges } = graphOf('export default () => 1\nconst { d } = () => 1\nlet e = function () {}\nfunction f() { return () => 1 }')
        expect(edges).toEqual(['binding:29 > function:37', 'binding:49 > function:53', 'binding:68 > function:68', 'file > function:37', 'function:68 > function:90', 'export:default > function:15'])
      })

      it('reaches a default function with no name through its export alone', { meta: { steps: 396 } }, () => {
        expect(graphOf('export default function () {}').edges).toEqual(['export:default > function:15'])
      })

      it('makes one export node per name, a quoted name included, each leading to the binding it names', { meta: { steps: 2430 } }, () => {
        const { nodes, edges } = graphOf('const a = 1\nexport { a, a as b }\nexport const x = 2\nexport { x as y, x as "z w" }')
        expect([nodes.slice(3), edges]).toEqual([
          ['export:a a line 2 binding binding:6', 'export:b b line 2 binding binding:6', 'export:x x line 3 binding binding:46', 'export:y y line 4 binding binding:46', 'export:z w z w line 4 binding binding:46'],
          ['export:a > binding:6', 'export:b > binding:6', 'export:x > binding:46', 'export:y > binding:46', 'export:z w > binding:46'],
        ])
      })

      it('passes on a star, names a named star and a re-export, and leaves out a type re-export', { meta: { steps: 1838 } }, () => {
        const { nodes, edges, stars } = graphOf('export * from "./s.ts"\nexport * as ns from "./t.ts"\nexport { q } from "./q.ts"\nexport type { T } from "./u.ts"\nexport { type V, w } from "./v.ts"')
        expect([nodes.slice(1), edges, stars]).toEqual([
          ['export:ns ns line 2 binding -', 'export:q q line 3 binding -', 'export:w w line 5 binding -'],
          ['file > ./s.ts (file)', 'file > ./t.ts (file)', 'export:ns > ./t.ts *', 'file > ./q.ts (file)', 'export:q > ./q.ts q', 'file > ./v.ts (file)', 'export:w > ./v.ts w'],
          ['./s.ts'],
        ])
      })

      it('leads a default or a specifier export of an import to that import, and of a binding to the binding', { meta: { steps: 2303 } }, () => {
        const { nodes, edges } = graphOf('import { a } from "./a.ts"\nconst b = 1\nexport default a\nexport { b as default2 }\nimport c from "./c.ts"\nexport { c }')
        expect([nodes.slice(2), edges]).toEqual([
          ['export:default default line 3 binding -', 'export:default2 default2 line 4 binding binding:33', 'export:c c line 6 binding -'],
          ['file > ./a.ts (file)', 'export:default > ./a.ts a', 'export:default2 > binding:33', 'file > ./c.ts (file)', 'export:c > ./c.ts default'],
        ])
      })

      it('reaches a value a type reads, by typeof, by a class or enum annotation, or through a qualified namespace name', { meta: { steps: 3430 } }, () => {
        const { nodes, edges } = graphOf('import { a } from "./a.ts"\nimport { C, E } from "./c.ts"\nimport * as N from "./n.ts"\ntype T = typeof a\nlet v: C\nlet w: E.One\nlet x: N.Y')
        expect([nodes.slice(1), edges]).toEqual([
          ['binding:107 v line 5 in file with C', 'binding:116 w line 6 in file with E', 'binding:129 x line 7 in file with N'],
          ['file > ./a.ts a', 'file > ./c.ts C', 'file > ./c.ts E', 'file > ./n.ts Y', 'file > ./a.ts (file)', 'file > ./c.ts (file)', 'file > ./n.ts (file)'],
        ])
      })

      it('reaches what a type import, a type specifier or an import type names, which compiling needs', { meta: { steps: 1459 } }, () => {
        const { edges } = graphOf('import type { A } from "./a.ts"\nimport { type B, c } from "./b.ts"\ntype M = import("./m.ts")')
        expect(edges).toEqual(['file > ./m.ts (file)', 'file > ./m.ts *', 'file > ./a.ts (file)', 'file > ./a.ts A', 'file > ./b.ts (file)', 'file > ./b.ts B'])
      })

      it('loads every export of a fixed dynamic import from the function holding it, never a computed one', { meta: { steps: 2243 } }, () => {
        const { edges } = graphOf('export function load(x) { import("./a.ts"); import(`./b.ts`); import(x); import(`./${x}.ts`) }')
        expect(edges).toEqual(['binding:7 > function:7', 'function:7 > ./a.ts (file)', 'function:7 > ./a.ts *', 'function:7 > ./b.ts (file)', 'function:7 > ./b.ts *', 'export:load > binding:7'])
      })

      it('never reads a parameter as the binding of the function taking it', { meta: { steps: 1584 } }, () => {
        const { edges } = graphOf('export function f(x) { return x }\nexport const g = (y) => y')
        expect(edges.filter((edge) => edge.startsWith('function'))).toEqual([])
      })

      it('loads a URL only when built against import.meta.url from a fixed path', { meta: { steps: 3738 } }, () => {
        const { edges } = graphOf('const u = new URL("./w.ts", import.meta.url)\nconst v = new URL("./x.ts")\nconst w = new URL(y, import.meta.url)\nconst z = new Thing("./z.ts", import.meta.url)')
        expect(edges).toEqual(['file > ./w.ts (file)', 'file > ./w.ts *'])
      })

      it('keeps the fixed patterns of each import.meta.glob by the code that loads them, and nothing for another meta call', { meta: { steps: 3020 } }, () => {
        const { globs, edges } = graphOf('const g = import.meta.glob("./p/*.ts")\nconst h = import.meta.glob(["./q/*.ts", x, "!./q/skip.ts"])\nconst i = import.meta.other("./r.ts")')
        expect([globs, edges]).toEqual([['file ./p/*.ts', 'file ./q/*.ts !./q/skip.ts'], []])
      })

      it('reaches what a value is worked out from from the binding holding it, by its initializer or a later assignment, never from itself', { meta: { steps: 3205 } }, () => {
        const { edges } = graphOf('import { live } from "./l.ts"\nconst L = live()\nlet x\nfunction setUp() { x = live() }\nlet n = 0\nn = n + 1')
        expect(edges).toEqual(['binding:53 > function:53', 'file > ./l.ts live', 'binding:36 > ./l.ts live', 'file > binding:89', 'function:53 > ./l.ts live', 'binding:51 > ./l.ts live', 'file > ./l.ts (file)'])
      })

      it('lists with a module binding only the imports no other code reads, leaving out a binding inside a function', { meta: { steps: 3791 } }, () => {
        const { nodes } = graphOf('import { one } from "./o.ts"\nimport { two } from "./t.ts"\nimport { both } from "./b.ts"\nconst a = one + both\nconst b = () => two\nconst c = both\nfunction inner() { const d = one }')
        expect(nodes.filter((node) => node.startsWith('binding'))).toEqual([
          'binding:94 a line 4 in file',
          'binding:115 b line 5 in file with two',
          'binding:135 c line 6 in file',
          'binding:144 inner line 7 in file',
          'binding:169 d line 7 in function:144',
        ])
      })

      it("makes no binding of a loop head's item, which the loop needs declared, but one of a for loop's counter", { meta: { steps: 2822 } }, () => {
        const { nodes } = graphOf('const xs = []\nfor (const item of xs) {}\nfor (const key in xs) {}\nfor (let i = 0; i < 1; i++) {}')
        expect(nodes.slice(1)).toEqual(['binding:6 xs line 1 in file', 'binding:74 i line 4 in file'])
      })

      it('binds a class, an enum and each declarator, marking only a regular expression literal or one built with RegExp as a pattern', { meta: { steps: 3265 } }, () => {
        const { nodes } = graphOf('class K {}\nenum E { A }\nexport default class {}\nconst re = new RegExp("x")\nconst no = new Other("x")\nconst lit = "x"\nlet bare')
        expect(nodes.slice(1)).toEqual([
          'binding:0 K line 1 in file',
          'binding:11 E line 2 in file',
          'binding:54 re line 4 in file pattern',
          'binding:81 no line 5 in file',
          'binding:107 lit line 6 in file',
          'binding:121 bare line 7 in file',
          'export:default default line 3 binding -',
        ])
      })

      it('loads nothing from a URL or dynamic import of a computed, missing or non-string path, nor from a URL against anything but import.meta.url', { meta: { steps: 8052 } }, () => {
        const source = [
          'const a = new URL()',
          'const b = new URL(1, import.meta.url)',
          'const c = import(1)',
          'const d = new URL("./w.ts", import.meta["url"])',
          'const e = new URL("./w.ts", other.meta.url)',
          'const f = new URL("./w.ts", import.meta.href)',
          'const g = new URL("./w.ts", import.meta.url.x)',
          'const h = new window.URL("./w.ts", import.meta.url)',
          'const i = new URL("./w.ts")',
        ].join('\n')
        expect(graphOf(source).edges).toEqual([])
      })

      it('keeps no pattern for a glob given nothing, and the text of one given a plain template', { meta: { steps: 1840 } }, () => {
        expect(graphOf('const g = import.meta.glob()\nconst h = import.meta.glob(`./t/*.ts`)').globs).toEqual(['file ', 'file ./t/*.ts'])
      })

      it('marks no pattern on another constructor, a RegExp reached through an object, a string or a declarator with no value', { meta: { steps: 2481 } }, () => {
        const { nodes } = graphOf('const a = new Foo("x")\nconst b = new window.RegExp("x")\nconst c = "x"\nconst d = /x/\nlet e')
        expect(nodes.filter((node) => node.endsWith('pattern'))).toEqual(['binding:76 d line 4 in file pattern'])
      })

      it("reads a namespace whole through a computed member or as another object's property, and one export through a static member or qualified name", { meta: { steps: 3380 } }, () => {
        const source = 'import * as ns from "./n.ts"\nconst a = ns["x"]\nconst b = ns.y\ntype T = ns.Z\nconst c = other.ns\nlet d: typeof ns.w'
        expect(graphOf(source).edges).toEqual(['file > ./n.ts *', 'binding:35 > ./n.ts *', 'file > ./n.ts y', 'binding:53 > ./n.ts y', 'file > ./n.ts Z', 'file > ./n.ts w', 'file > ./n.ts (file)'])
      })

      it('holds an assigned value in the variable assigned, never in an object whose member is assigned', { meta: { steps: 4536 } }, () => {
        const source = 'let x = 1\nconst o = { x: 0 }\nfunction f() { o.x = g(); x = h() }\nconst g = () => 1\nconst h = () => 2\nlet y\ny = g()'
        expect(graphOf(source).edges).toEqual([
          'binding:29 > function:29',
          'binding:71 > function:75',
          'binding:89 > function:93',
          'file > binding:71',
          'binding:105 > binding:71',
          'function:29 > binding:16',
          'function:29 > binding:71',
          'function:29 > binding:89',
          'binding:4 > binding:89',
        ])
      })

      it('reaches a class, enum, function or destructured name a type names, exported or not', { meta: { steps: 4438 } }, () => {
        const source = 'class C {}\nenum E { A }\nfunction F() {}\nexport class D {}\nexport default class {}\ntype U = typeof C | E | typeof F | typeof D\nconst [z] = [1]\ntype V = typeof z'
        expect(graphOf(source).edges).toEqual(['binding:24 > function:24', 'file > binding:0', 'file > binding:11', 'file > binding:24', 'file > binding:47', 'file > binding:132', 'export:D > binding:47'])
      })

      it('loads the file an import type or a typeof import names, and reads the export its first name names or, naming none, every export', { meta: { steps: 2117 } }, () => {
        expect(graphOf('type A = import("./a.ts").X.Y.Z\ntype B = typeof import("./b.ts")\ntype C = import("./c.ts").W').edges).toEqual([
          'file > ./a.ts (file)',
          'file > ./a.ts X',
          'file > ./b.ts (file)',
          'file > ./b.ts *',
          'file > ./c.ts (file)',
          'file > ./c.ts W',
        ])
      })

      it('reaches a type specifier and every name of a type import, and leads a quoted export and a default namespace export to their imports', { meta: { steps: 2178 } }, () => {
        const source = 'import { a, type b } from "./m1.ts"\nimport def, * as ns from "./m2.ts"\nimport type { c } from "./m3.ts"\nexport { a as "q r" }\nexport default ns'
        expect(graphOf(source).edges).toEqual(['file > ./m1.ts (file)', 'file > ./m1.ts b', 'file > ./m2.ts (file)', 'file > ./m3.ts (file)', 'file > ./m3.ts c', 'export:q r > ./m1.ts a', 'export:default > ./m2.ts *'])
      })

      it('exports each declarator, destructured or not, a function and a re-export, leaving out a type specifier', { meta: { steps: 3613 } }, () => {
        const source = 'export const [d1] = [1]\nexport const e1 = 1, e2 = 2\nexport function f1() {}\nexport { g1 } from "./g.ts"\nexport type { T1 } from "./t.ts"\nexport { type h1 }\nconst h1 = 1'
        const { nodes, edges } = graphOf(source)
        expect([nodes.filter((node) => node.startsWith('export')), edges]).toEqual([
          ['export:d1 d1 line 1 binding binding:13', 'export:e1 e1 line 2 binding binding:37', 'export:e2 e2 line 2 binding binding:45', 'export:f1 f1 line 3 binding binding:59', 'export:g1 g1 line 4 binding -'],
          ['binding:59 > function:59', 'export:d1 > binding:13', 'export:e1 > binding:37', 'export:e2 > binding:45', 'export:f1 > binding:59', 'file > ./g.ts (file)', 'export:g1 > ./g.ts g1'],
        ])
      })

      it('leads a default or renamed export of an import to the import with no binding, and an export of an undeclared name nowhere', { meta: { steps: 1565 } }, () => {
        const { nodes, edges } = graphOf('import { a } from "./a.ts"\nexport default a\nexport { a as b }\nexport { missing }')
        expect([nodes.filter((node) => node.startsWith('export')), edges]).toEqual([
          ['export:default default line 2 binding -', 'export:b b line 3 binding -', 'export:missing missing line 4 binding -'],
          ['file > ./a.ts (file)', 'export:default > ./a.ts a', 'export:b > ./a.ts a'],
        ])
      })

      it('loads a URL against import.meta.url alone, never new.target or a computed member of import.meta', { meta: { steps: 3285 } }, () => {
        const source = 'function f() { return new URL("./a.ts", new.target.url) }\nconst g = new URL("./b.ts", import.meta[url])\nconst h = new URL("./c.ts", import.meta.url)'
        expect(graphOf(source).edges).toEqual(['binding:0 > function:0', 'file > ./c.ts (file)', 'file > ./c.ts *'])
      })

      it('walks past a hole in an array to the element after it', { meta: { steps: 985 } }, () => {
        expect(graphOf('const x = 1\nconst a = [, x]').edges).toEqual(['file > binding:6', 'binding:18 > binding:6'])
      })

      it('loads each fixed import or URL after a computed one', { meta: { steps: 3148 } }, () => {
        const source = 'const a = import(p)\nconst b = import("./b.ts")\nconst c = new URL(p, import.meta.url)\nconst d = new URL("./d.ts", import.meta.url)'
        expect(graphOf(source).edges).toEqual(['file > ./b.ts (file)', 'file > ./b.ts *', 'file > ./d.ts (file)', 'file > ./d.ts *'])
      })

      it('resolves a typeof to every declarator of a module statement, past an export with no declaration and a destructured declarator', { meta: { steps: 3884 } }, () => {
        const source = 'const x = 1\nexport { x }\nexport const y = 1\nconst a = 1, b = 2\nconst [c] = [1], d = 2\ntype T = typeof y | typeof b | typeof d'
        expect(graphOf(source).edges).toEqual(['file > binding:38', 'file > binding:57', 'file > binding:80', 'export:x > binding:6', 'export:y > binding:38'])
      })

      it('exports a destructured declarator and the one after it, and the specifier after one naming nothing', { meta: { steps: 2153 } }, () => {
        expect(graphOf('export const [p] = [1], q = 2\nexport { missing, z }\nconst z = 1').edges).toEqual(['export:p > binding:13', 'export:q > binding:24', 'export:z > binding:58'])
      })

      it('leads a named default function or class to its binding, and a default of an undeclared name nowhere', { meta: { steps: 1354 } }, () => {
        const exportsOf = (source: string): string[][] => {
          const { nodes, edges } = graphOf(source)
          return [nodes.filter((node) => node.startsWith('export')), edges]
        }
        expect([exportsOf('export default function f() {}'), exportsOf('export default class K {}'), exportsOf('export default missing')]).toEqual([
          [['export:default default line 1 binding binding:15'], ['binding:15 > function:15', 'export:default > binding:15']],
          [['export:default default line 1 binding binding:15'], ['export:default > binding:15']],
          [['export:default default line 1 binding -'], []],
        ])
      })

      it('reaches a named default function or class a type reads by name', { meta: { steps: 1974 } }, () => {
        expect([graphOf('export default function F() {}\ntype T = typeof F').edges, graphOf('export default class K {}\nlet k: K').edges]).toEqual([
          ['binding:15 > function:15', 'file > binding:15', 'export:default > binding:15'],
          ['file > binding:15', 'export:default > binding:15'],
        ])
      })

      it('holds a read assigned to a destructured name in that name, never in the declarator around the assignment', { meta: { steps: 1845 } }, () => {
        expect(graphOf('let [d] = [1]\nconst g = () => 1\nconst y = (d = g())').edges).toEqual(['binding:20 > function:24', 'file > binding:20', 'binding:4 > binding:20'])
      })

      it('binds a destructured declarator once under all its names, exporting each name and resolving each typeof to it', { meta: { steps: 1998 } }, () => {
        const { nodes, edges } = graphOf('export const [a, { b, c: [d] }, ...e] = list\ntype T = typeof d')
        expect([nodes.filter((node) => !node.startsWith('file')), edges]).toEqual([
          ['binding:13 a, b, d, e line 1 in file', 'export:a a line 1 binding binding:13', 'export:b b line 1 binding binding:13', 'export:d d line 1 binding binding:13', 'export:e e line 1 binding binding:13'],
          ['file > binding:13', 'export:a > binding:13', 'export:b > binding:13', 'export:d > binding:13', 'export:e > binding:13'],
        ])
      })

      it('makes one export node for a name declared twice, as TypeScript merges them, leading to both bindings', { meta: { steps: 1554 } }, () => {
        const { nodes, edges } = graphOf('export class A {}\nexport namespace A {\n  export const y = 2\n}')
        expect([nodes.filter((node) => node.startsWith('export')).length, edges.filter((edge) => edge.startsWith('export'))]).toEqual([1, ['export:A > binding:7', 'export:A > binding:25']])
      })

      it('reaches a namespace its file reads as a value, never through a key, a property, a shadowing name or its own name', { meta: { steps: 12428 } }, () => {
        const ns = 'namespace N {\n  export const y = 1\n}\n'
        const reads = ['export const a = N.y', 'N.y', 'console.log(1)\nN.y', 'N = 1', 'export const o = { N: 1 }\nexport const p = o.N', 'export function g(N: number) { return N }', 'export namespace A.N {\n  export const z = 2\n}']
        expect(reads.map((read) => graphOf(ns + read).edges.filter((edge) => edge.endsWith('> binding:0')))).toEqual([['file > binding:0', 'binding:50 > binding:0'], ['file > binding:0'], ['file > binding:0'], [], [], [], []])
      })

      it('passes over an export with no declaration and a namespace of another name to the one a read spells', { meta: { steps: 3376 } }, () => {
        const source = 'const k = 1\nexport { k }\nnamespace M {\n  export const z = 0\n}\nnamespace N {\n  export const y = 1\n}\nexport const n = N.y'
        expect(graphOf(source).edges.filter((edge) => edge.startsWith('binding:112'))).toEqual(['binding:112 > binding:62'])
      })

      it('finds a namespace or enum in scope past an earlier statement, through its export, and inside a namespace body', { meta: { steps: 4019 } }, () => {
        const sources = ['const k = 1\nexport namespace N {\n  export const y = 1\n}\nexport const n = N.y', 'namespace O {\n  enum E {\n    A = 1,\n  }\n  export const z = E.A\n}']
        expect(sources.map((source) => graphOf(source).edges.filter((edge) => edge.startsWith('binding:69 >') || edge.startsWith('binding:55 >')))).toEqual([['binding:69 > binding:19'], ['binding:55 > binding:16']])
      })

      it('binds a dotted namespace by its leftmost name, leading it to its members', { meta: { steps: 1246 } }, () => {
        expect(graphOf('export namespace A.B {\n  export const x = 1\n}').edges).toEqual(['binding:7 > binding:38', 'export:A > binding:7'])
      })

      it('reads a namespace whole when it is an operand, never as a member named by the other operand', { meta: { steps: 1028 } }, () => {
        expect(graphOf('import * as ns from "./n.ts"\nconst v = ns + 1').edges).toEqual(['file > ./n.ts *', 'binding:35 > ./n.ts *', 'file > ./n.ts (file)'])
      })

      it('holds nothing in a binding read beside another in an expression, which assigns neither', { meta: { steps: 1716 } }, () => {
        expect(graphOf('const b = 1\nconst c = 2\nconsole.log(b + c)').edges).toEqual(['file > binding:6', 'file > binding:18'])
      })

      it('names every binding of a pattern past a hole, a default and a rest, in an array and an object alike', { meta: { steps: 1582 } }, () => {
        expect(graphOf('export const [, a = 1, { b, ...r }, ...e] = list').edges).toEqual(['export:a > binding:13', 'export:b > binding:13', 'export:r > binding:13', 'export:e > binding:13'])
      })

      it('walks on past a hole in an array to the statements after it, and finds no enum declared only in a function from a read outside it', { meta: { steps: 3253 } }, () => {
        const sources = ['const x = 1\nconst a = [x, , ]\nconst b = x', 'function f() {\n  enum E {\n    A = 1,\n  }\n}\nexport const v = E.A']
        expect(sources.map((source) => graphOf(source).edges)).toEqual([
          ['file > binding:6', 'binding:18 > binding:6', 'file > binding:6', 'binding:36 > binding:6'],
          ['binding:0 > function:0', 'export:v > binding:56'],
        ])
      })

      it('walks an element before a hole in an array, as the children are taken first to last', { meta: { steps: 985 } }, () => {
        expect(graphOf('const x = 1\nconst a = [x, , ]').edges).toEqual(['file > binding:6', 'binding:18 > binding:6'])
      })

      it('leads a namespace to its own declarations alone, never to one inside a function of it, and nothing else to what it holds', { meta: { steps: 2273 } }, () => {
        const [inNamespace, inClass] = ['namespace N {\n  export function f() { const local = 1 }\n}', 'const C = class { static { let z = 1 } }'].map((source) => graphOf(source).edges)
        expect([inNamespace, inClass]).toEqual([['binding:23 > function:23', 'binding:0 > binding:23'], []])
      })

      it('climbs past an assignment to a parameter to the declarator holding it', { meta: { steps: 1693 } }, () => {
        expect(graphOf('const g = () => 1\nfunction f(p) { const y = (p = g()) }').edges).toEqual(['binding:6 > function:10', 'binding:18 > function:18', 'function:18 > binding:6', 'binding:40 > binding:6'])
      })

      it('exports nothing for a declarator binding no name, and the declarator after it as usual', { meta: { steps: 812 } }, () => {
        expect(graphOf('export const [] = list, ok = 1').edges).toEqual(['export:ok > binding:24'])
      })

      it('exports nothing for a declaration marked declare', { meta: { steps: 469 } }, () => {
        expect(graphOf('export declare const x: number').nodes.filter((node) => node.startsWith('export'))).toEqual([])
      })

      it('binds a named namespace, exported or not, leading it to every declaration in its body, and no ambient module', { meta: { steps: 1690 } }, () => {
        const { nodes, edges } = graphOf('export namespace util {\n  export function join() {}\n  const inner = 1\n}\ndeclare module "x" {}')
        expect([nodes.filter((node) => node.startsWith('binding') || node.startsWith('export')), edges]).toEqual([
          ['binding:7 util line 1 in file', 'binding:33 join line 2 in file', 'binding:60 inner line 3 in file', 'export:util util line 1 binding binding:7'],
          ['binding:33 > function:33', 'binding:7 > binding:33', 'binding:7 > binding:60', 'export:util > binding:7'],
        ])
      })

      it('holds nothing in an assignment to a parameter, and a read assigned to a destructured name in that name', { meta: { steps: 2612 } }, () => {
        const { edges } = graphOf('const g = () => 1\nlet [d] = [1]\nfunction f(p) { p = g(); d = g() }')
        expect(edges).toEqual(['binding:6 > function:10', 'binding:32 > function:32', 'function:32 > binding:6', 'function:32 > binding:6', 'binding:22 > binding:6'])
      })

      it('holds what a class extends and reads in its fields, so the import goes with it', { meta: { steps: 1411 } }, () => {
        const { nodes, edges } = graphOf('import { B } from "./b.ts"\nclass C extends B { x = B.y }')
        const reads = ['file > ./b.ts B', 'binding:27 > ./b.ts B']
        expect([nodes.filter((node) => node.startsWith('binding')), edges]).toEqual([['binding:27 C line 2 in file with B'], [...reads, ...reads, 'file > ./b.ts (file)']])
      })

      it('lists an import with no binding inside an unbound callback, nor with a function read just past its end', { meta: { steps: 2928 } }, () => {
        const alongside = (source: string): string[] => graphOf(source).nodes.filter((node) => node.includes(' with '))
        expect([alongside('import { a } from "./a.ts"\n[1].map(() => { const inner = a })'), alongside('import { a } from "./a.ts"\nfunction f() { return a }a')]).toEqual([[], []])
      })

      it('reaches a binding a function reads from that function, and an object method from the code holding the object', { meta: { steps: 2168 } }, () => {
        const { edges } = graphOf('const f = () => f()\nconst obj = { m() { return f } }\nexport { obj as default }')
        expect(edges).toEqual(['binding:6 > function:10', 'file > function:35', 'function:10 > binding:6', 'function:35 > binding:6', 'export:default > binding:26'])
      })
    },
  )
})
