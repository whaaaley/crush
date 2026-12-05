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
            basis: 'a971f244bcf548bfef31c864e8519ee815bdbd2c3b81e4c3af590d5e20d5c2f3',
            reason: "a target's namespace field is true by its type and read only by its presence, so another value would read the same",
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileWalkOf|2|[]',
            basis: '03199941df8b5fb234169f71061a40892f5dbc62f44e76bb36ca72e7c90b1dda',
            reason: 'a stray first entry in a list the walk fills is no node of any kind a later pass reads, so each pass passes over it',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileWalkOf.enter|0|readTypes.has(node.type)',
            basis: 'aa69a6878566a706e63300d0152c7f5f7bef6040ea50621e2193d591bcbffb99',
            reason: 'the later pass over reads acts only on the kinds it names, so listing every node there would change no edge and the check only keeps the list short',
          },
          {
            id: 'behavior|src/graph/symbols/file.ts|fileSymbolsOf.scopedDeclarationOf|1|undefined',
            basis: 'de6d309b4cbab948ec7cc59c3782db0f9b13da965de994d403e3e37b61b67c6c',
            reason: 'a read finding no namespace or enum in scope reaches no binding and no import whatever stands for none, so it adds no edge either way',
          },
          {
            id: "tell|src/graph/symbols/file.ts|fileSymbolsOf|0|[...bindingNodes].filter(([node]) => node.type === 'TSEnumDeclaration' %7C%7C node.type === 'TSModuleDeclaration')",
            basis: '291a197e2c135868e597f9f448d32a8234b0663ba3582352c5b130c83585f956',
            reason: 'only a file declaring a namespace or enum of a name needs the walk for it, so the check spares walks that would find nothing and changes no answer',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf|0|node.type === 'TSEnumDeclaration' %7C%7C node.type === 'TSModuleDeclaration'",
            basis: '1eadbed8959895eb79421fe6790c11f1612848b08f1ec0c5dd8d383f988baf9a',
            reason: 'only a file declaring a namespace or enum of a name needs the walk for it, so the check spares walks that would find nothing and changes no answer',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf.scopedDeclarationOf|1|!scopedNames.has(name)',
            basis: '0569d5204ae8ca62361c8c76b6067228eff4acb0802f5381ced404172282a978',
            reason: 'only a file declaring a namespace or enum of a name needs the walk for it, so the check spares walks that would find nothing and changes no answer',
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf.scopedDeclarationOf|0|[]',
            basis: '7c961281f4c51a3f9f3de3fb347dde3e879d108ac426ef843ba9925e1b633417',
            reason: 'a node that is no block or switch case holds no statements, and a stray entry in their place is no namespace or enum, so the walk finds nothing more',
          },
          {
            id: 'behavior|src/graph/symbols/file.ts|fileSymbolsOf.scopedDeclarationOf|0|undefined',
            basis: 'b9700a8dba53501d13166052a5b46ca9192334e1d6c1adecc78a34a381a2a154',
            reason: 'a read finding no namespace or enum in scope, as of a built-in global, reaches no binding and no import whatever stands for none, so it adds no edge either way',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf.isMerged|0|parent?.type === 'ExportNamedDeclaration'",
            basis: '2d60c73596c212e8580961b69dba93c9ced79bedbe526a651766e9b060921983',
            reason: 'an export in a namespace body declares a member inside that namespace, whose own group is found first and holds every read the member makes, so grouping it without the program check changes no list',
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf.isMerged|0|parents.get(parent) === program',
            basis: '7a50082fae3496288e1a541b29949e445047905c6b854d65fe5c6a6d7b811fea',
            reason: 'an export in a namespace body declares a member inside that namespace, whose own group is found first and holds every read the member makes, so grouping it without the program check changes no list',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf.isMerged|0|parents.get(parent) === program',
            basis: '5d1a11620df38ae31fb3bb4893141d7e1a1df097ec24d190909774a62ff7e5f2',
            reason: 'an export in a namespace body declares a member inside that namespace, whose own group is found first and holds every read the member makes, so grouping it without the program check changes no list',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf.isMerged|0|?.',
            basis: '431a4731f969cbb199a313f4cd0af4ce09e076f59ee73dac4293567fa979aa80',
            reason: 'every declaration sits below the program, so its parent always exists and the optional chain only narrows the type',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf|0|parent',
            basis: '831d45e3dfdf3eab335639e85703dbe89544d8ba2758793d6a618a2ebf1776f8',
            reason: 'a read identifier always has a parent, so the check only narrows the type for the own-name test after it',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf|1|!held',
            basis: 'bda4f054d59ee8038e32af4aa2e96247ef218245def68b976019b2562e83f2bc',
            reason: 'a declaration with no binding has no names either, so the loop over its names exports nothing whether or not the check skips it',
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf.namesAt|0|[]',
            basis: 'f83b950da7acd0ed6a420e6fb8f7f99a4c8795081568d2e76c8c6f81d0045fbc',
            reason: 'a name no declaration spells is never read by a typeof, so a stray one changes nothing',
          },
          {
            id: "crush|src/graph/symbols/file.ts|namesOf|0|next.type === 'RestElement'",
            basis: 'f0c603fb1f55676701839c4ec8f243484cfbe2fc3374aec9e25aa330592cc936',
            reason: 'any other node has no argument, which the node filter drops, so the kind check only narrows the type',
          },
          {
            id: "tell|src/graph/symbols/file.ts|holdsPattern|0|init.callee.type === 'Identifier'",
            basis: 'a9aef2b413b0dcf1e4d675b81f60fdffd5f24b9b6c2aa6c520a20555a63b57af',
            reason: 'only an identifier callee carries a name, so another callee fails the name check as it fails this one, and this check only narrows the type',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf.targetOf|0|parent.object === read',
            basis: '9149577d7ab5301fada64c4aca094861e020027ae27eba6b6aceea88f1c5a4e6',
            reason: 'a read identifier under a static member is always its object, since a static property is no read, so the position check only narrows the type',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf.targetOf|0|parent.left === read',
            basis: '8293de073a85167bc023182b1eec06c7d5966e2b942bc677f5020cb3142648a0',
            reason: 'a read identifier under a qualified name is always its left, since the right is no read, so the position check only narrows the type',
          },
          {
            id: "tell|src/graph/symbols/file.ts|nameOf|0|String(Reflect.get(node, 'value'))",
            basis: '6a910df00e07936e95eaa132058684ebd59b7f065643117832a82e17b54318e7',
            reason: 'a specifier written as a string is a string literal, whose value is already a string, so the conversion changes nothing',
          },
          {
            id: 'same-result|src/graph/symbols/file.ts|fixedTextOf|0|!node',
            basis: '01dff72bdc8180c597ac30237a5b2e2c083cc8f61d04912bb101ba49f18a5bfd',
            reason: 'a missing argument and an argument of another kind both give no text, so the early return only spares the checks after it',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fixedTextOf|0|node.type === 'Literal'",
            basis: 'ee86e86a60dfaac996228c10ad11e616c2eb6e1d6671fc12239f291da70b1574',
            reason: 'among the expressions a specifier can be, only a string literal holds a string value, so the kind check and the value check agree',
          },
          {
            id: "same-result|src/graph/symbols/file.ts|fixedTextOf|0|node.type === 'Literal'",
            basis: '16125b15376db66bea625caf21a446a59f25e1e49338b79532c3402dfcb09626',
            reason: 'among the expressions a specifier can be, only a string literal holds a string value, so the kind check and the value check agree',
          },
          {
            id: "tell|src/graph/symbols/file.ts|fixedTextOf|0|''",
            basis: '62592ccbc4e94d7fc404185e9527631adeebba4155726f9dec95b1a97e883076',
            reason: 'a template with nothing substituted has exactly one part, and only a tagged template leaves a part uncooked, so the join and the raw text give the same text',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fixedTextOf|0|quasi.value.cooked',
            basis: '2f23866fc4882dce06337300610094b63d61044e75b8c73f9afa7766be52f497',
            reason: 'a template with nothing substituted has exactly one part, and only a tagged template leaves a part uncooked, so the join and the raw text give the same text',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fixedTextOf|0|quasi.value.raw',
            basis: '03d8c17ac90544ba2f397a88d0fca70924d04d54e9ac712e5ddbdd3f4bef7f75',
            reason: 'a template with nothing substituted has exactly one part, and only a tagged template leaves a part uncooked, so the join and the raw text give the same text',
          },
          {
            id: "same-result|src/graph/symbols/file.ts|fixedTextOf|0|node.type === 'TemplateLiteral'",
            basis: 'c4e2299935ddef5bfcb431738d4310a7f8b7afe277427a8e599c0d035fb53796',
            reason: 'a template with nothing substituted has exactly one part, and only a tagged template leaves a part uncooked, so the join and the raw text give the same text',
          },
          {
            id: "crush|src/graph/symbols/file.ts|holdsPattern|0|init.callee.type === 'Identifier'",
            basis: 'a4d5c2ed6273436911d445f5ec34ad48a951ea0f326d228cec394d974b8f575b',
            reason: 'only an identifier callee carries a name, so another callee fails the name check as it fails this one, and this check only narrows the type',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf.edge|0|'key' in to",
            basis: '048a9c9d17dde800a1b873f9046820c10ddaef147b9c07867b0a9c1826494811',
            reason: 'an import target carries no key and never names the node it leaves, so the check only narrows the type',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf|0|?.',
            basis: '94e65b2501826c607dcc791e5a0e037db028a3fabd68fd1bc149d3f459f810e9',
            reason: 'a function always sits below the program, so it always has a parent',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf|1|?.',
            basis: 'be836a4a31c093ff86e87dfcccd52659d88d02a163ab8f8261b559900bd80c1a',
            reason: 'a function always sits below the program, so it always has a parent',
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf|0|true',
            basis: '9fb5e9a93a37616428a5cd51f53e4db9b23c9f58c5b8a32b3bb64f6c10b80f44',
            reason: "a target's namespace field is true by its type and read only by its presence, so another value would read the same",
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf|1|true',
            basis: 'ca1d9c85af1c66e4a602c0d397dad00773dfdbf303b43a1e52ce2624ecfacb0a',
            reason: "a target's namespace field is true by its type and read only by its presence, so another value would read the same",
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf|2|true',
            basis: 'accdfc0611f8e418420bbea15c982bf57efd7ba42eeac4ca4aaae35b1b545272',
            reason: "a target's namespace field is true by its type and read only by its presence, so another value would read the same",
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf|3|true',
            basis: 'b6cd5c5a84b429b7c9fe6422075bac23b3dad262117a5d79f449ece4d86de170',
            reason: "a target's namespace field is true by its type and read only by its presence, so another value would read the same",
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf.targetOf|1|!definition',
            basis: '0f58354b38bf4d7513f034a2b1bedebfe765ab857974a3b6e94a785ac75aca48',
            reason: 'a missing definition finds no binding and no import either, so the guard only lets the lookups take a node',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf.targetOf|0|parent?.type === 'MemberExpression'",
            basis: '0e6c7ce979333fc23fd8fe8d5eb552e021d7c7021bdec30294850fd91022236c',
            reason: 'a read always has a parent, and only a member has an object and only a qualified name a left, so the kind check only narrows the type',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf.targetOf|0|?.',
            basis: 'cf83623e8512f1fc04a819a8a0f0fb18e13e7fd8e1b57e33e67e60e412207641',
            reason: 'a read always has a parent, and only a member has an object and only a qualified name a left, so the kind check only narrows the type',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf.targetOf|1|?.',
            basis: 'ab3e6b46aea38cfaf93f9c3feedac7cd3c8f63d985248887c4b996ae3b293f12',
            reason: 'a read always has a parent, and only a member has an object and only a qualified name a left, so the kind check only narrows the type',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf.noteRead|0|definition',
            basis: '248deb6a18239d4c42a1b72c4a65a1d1570177401f9dc3c33a8ea172e658662e',
            reason: 'a missing definition is no import either, so the guard only lets the lookup take a node',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf.valueHolderOf|0|assigned',
            basis: 'caf65d790d52336677e006333cba2f0a5d9f8494b4a8f82d142efe08fd063b11',
            reason: 'a missing definition names no binding either, so the guard only lets the lookup take a node',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf|2|?.',
            basis: 'b18fe5cc00866662a40b4ef3b66f6dc136c1daa04172997a9307cc37c346884e',
            reason: 'a read identifier always has a parent, so the optional chain never meets a missing one',
          },
          {
            id: 'reach|src/graph/symbols/file.ts|fileSymbolsOf|3|?.',
            basis: 'bac0dd54dae4c2419524a972f191daa1b9bec388da050812debe7d40a02f2a3b',
            reason: 'a read identifier always has a parent, so the optional chain never meets a missing one',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf|0|node.type === 'TSTypeReference'",
            basis: '57d2b122100533724fa70a89a6ec30740d0945cc13c1a46faa1a79334004c1de',
            reason: 'only a type reference carries a type name, so any other node gives none either way',
          },
          {
            id: 'side|src/graph/symbols/file.ts|fileSymbolsOf|0|specifier',
            basis: '2e220e2ec7536bd87c82b0d1b2acf8859cdcf2e61595ab822432165c20b97fa3',
            reason: 'an import type takes only a string literal, so its text is always fixed',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf|0|node.callee.type === 'Identifier'",
            basis: '4d825f237170fbc80d635ebee67525153bbf5109b599b4fc8086c662deb432e4',
            reason: 'only an identifier callee carries a name, so another callee fails the name check as it fails this one, and this check only narrows the type',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf|0|imported',
            basis: '0381d6056543453bfade845619db54af59d6c5208074e0d049f4db80c42e0095',
            reason: 'every specifier got a target above and only a named one has an import kind, so neither check sets one apart and both only narrow the type',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf|2|specifier.type === 'ImportSpecifier'",
            basis: '6f2886c3c1825d795833c07d72fcd9e60f4c7b14aa799ea798b2ce1616e49964',
            reason: 'every specifier got a target above and only a named one has an import kind, so neither check sets one apart and both only narrow the type',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf|2|'key' in target",
            basis: 'a5c641d011191d723bea9107299d1845b97a405fb54c0b6756a0633a290c3b8d',
            reason: 'the record reads a missing and an empty binding alike, so setting one from an import target changes nothing and the check only narrows the type',
          },
          {
            id: "crush|src/graph/symbols/file.ts|fileSymbolsOf|0|'key' in target",
            basis: 'ac23693532a2afbaa5faabfc6cc97118b862a5821cc9f737cf7217ad6e3a690e',
            reason: 'the record reads a missing and an empty binding alike, so setting one from an import target changes nothing and the check only narrows the type',
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf|4|[]',
            basis: '05d5f6d34479d249e05c25844d72c5711dc056661ac82353a1c836e728375aaf',
            reason: 'a missing declaration and one with no binding both export nothing, so the empty list only spares a lookup',
          },
          {
            id: 'crush|src/graph/symbols/file.ts|fileSymbolsOf|0|declaration',
            basis: '3a5af65b7fbe4ad04406731a8b6a14f58f50216866ad91cf0f6699f3f1cc037d',
            reason: 'a missing declaration and one with no binding both export nothing, so the empty list only spares a lookup',
          },
          {
            id: 'tell|src/graph/symbols/file.ts|fileSymbolsOf|0|offset >= node.start',
            basis: 'c41d8d0ae443f8cfbfb0f17963e43b782af0cb43c89f67c22ec0600e8fc6dd49',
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
