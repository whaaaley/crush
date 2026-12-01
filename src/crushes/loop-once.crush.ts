import { lineStartOf, ofType, tokenAt } from '../utils/ast.ts'
import { type Crush, forksFor, replaced, type Site } from './crush.ts'
import { blankPattern, flagNameOf, headCloseOf, indentAt, jumpsIn, labeledStartOf, takesElse } from './fold.ts'

const jumps: ReadonlySet<string> = new Set(['BreakStatement', 'ContinueStatement'])
const continues: ReadonlySet<string> = new Set(['ContinueStatement'])
const firstItem = 'function* (items) { for (const item of items) { yield item; return } }'
const firstKey = 'function (object) { for (const key in object) return { __proto__: null, [key]: 0 }; return { __proto__: null } }'

// Runs a loop at most once, keeping every break, continue and label it holds working.
// A while holding no break or continue of its own becomes an if; one holding either, or standing where an if would take an else written after it, becomes a for whose flag fails its test from the second pass on.
// A for keeps its head inside a block declaring the flag, its test failing from the second pass on, which a do...while never needs, since forcing its test false already runs it once.
// The flag takes a name the file never writes, so it shadows nothing of the program's own.
// A for...of or for...in whose braced body holds no continue of its own ends its body with a break.
// One that does walks a generator yielding its first item and closing the iterator, or an object holding only the first key it would see.
export const loopOnce: Crush = {
  name: 'loop-once',
  decisionKinds: ['while', 'for', 'forOf', 'forIn'],
  sitesIn: ({ source, forks, shape }) => {
    return forksFor(loopOnce, forks).map((decision): Site => {
      const { node, probe } = decision
      const siteOf = (edits: Site['edits']): Site => ({ decision: decision.id, start: probe.start, end: probe.end, side: 'repeat', forced: 'once', edits, dedents: [] })
      const once = flagNameOf(source)
      if (node.type === 'WhileStatement') {
        if (!jumpsIn(shape, node, node.body, jumps) && !takesElse(shape, node)) return siteOf([{ start: node.start, end: node.start + 'while'.length, text: 'if' }])
        const close = headCloseOf({ source, comments: shape.comments, testEnd: probe.end, bodyStart: node.body.start })
        return siteOf([
          { start: node.start, end: probe.start, text: `for (let ${once} = true; ${once} && (` },
          { start: probe.end, end: close, text: `); ${once} = false)` },
        ])
      }

      if (node.type === 'ForStatement') {
        const start = labeledStartOf(shape, node)
        // With no update of its own, the flag takes the place between the head's last `;` and its `)`.
        const semicolon = tokenAt({ source, comments: shape.comments, token: ';', from: probe.end, to: node.body.start }) + 1
        const update = node.update
          ? { start: node.update.start, end: node.update.start, text: `${once} = false, ` }
          : { start: semicolon, end: headCloseOf({ source, comments: shape.comments, testEnd: semicolon, bodyStart: node.body.start }) - 1, text: ` ${once} = false` }
        return siteOf([
          { start, end: start, text: `{ let ${once} = true; ` },
          { start: probe.start, end: probe.start, text: `${once} && (` },
          { start: probe.end, end: probe.end, text: ')' },
          update,
          { start: node.end, end: node.end, text: ' }' },
        ])
      }

      const { body } = node.type === 'ForOfStatement' ? node : ofType(node, 'ForInStatement')
      if (body.type === 'BlockStatement' && !jumpsIn(shape, node, body, continues)) {
        const last = body.body.at(-1)
        const closeLine = lineStartOf(source, body.end - 1)
        // A body whose closing brace has a line to itself takes the break as a last line, ended by the line terminator before it, and any other takes it after its last statement.
        const terminator = source.slice(closeLine - 2, closeLine) === '\r\n' ? '\r\n' : source.charAt(closeLine - 1)
        if (closeLine > body.start && blankPattern.test(source.slice(closeLine, body.end - 1))) {
          return siteOf([{ start: closeLine, end: closeLine, text: `${last ? indentAt(source, last.start) : `${indentAt(source, body.end)}  `}break${terminator}` }])
        }

        const at = last ? last.end : body.start + 1
        return siteOf([{ start: at, end: at, text: last ? `${source.charAt(at - 1) === ';' ? '' : ';'} break` : ' break ' }])
      }

      // A body of one statement that is no continue takes braces with the break after it.
      if (body.type !== 'BlockStatement' && body.type !== 'ContinueStatement' && !jumpsIn(shape, node, body, continues)) {
        return siteOf([
          { start: body.start, end: body.start, text: '{ ' },
          { start: body.end, end: body.end, text: `${source.charAt(body.end - 1) === ';' ? '' : ';'} break }` },
        ])
      }

      const iterable = source.slice(probe.start, probe.end)
      const wrapper = decision.kind === 'forOf' ? firstItem : firstKey
      const firstOnly = `(${wrapper})((${iterable}))`
      return replaced(decision, 'repeat', 'once', probe, firstOnly)
    })
  },
}
