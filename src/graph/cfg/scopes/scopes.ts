import type { Node, Program, VariableDeclaration } from 'oxc-parser'
import type { NodeOf } from '../../../utils/ast.ts'

export type ScopeType = 'global' | 'module' | 'function' | 'function-expression-name' | 'class' | 'class-field-initializer' | 'class-static-block' | 'catch' | 'block' | 'for' | 'switch' | 'with'

export type DefinitionType = 'Variable' | 'Parameter' | 'FunctionName' | 'ClassName' | 'ImportBinding' | 'CatchClause'

// How a name is declared: the identifier that names it, the node declaring it, and a variable's `var`, `let` or `const`.
export type Definition = {
  type: DefinitionType
  name: Node
  node: Node
  kind: string | undefined
}

export type Variable = {
  name: string
  scope: Scope
  defs: [Definition, ...Definition[]]
}

// A use of a name from one scope: a read, a write, or both, with the value a write stores.
export type Reference = {
  identifier: NodeOf<'Identifier'>
  from: Scope
  isRead: boolean
  isWrite: boolean
  writeExpr: Node | null
  isRuntime: boolean
}

// One scope as eslint-scope builds it, with its references in the order eslint-scope records them.
// Only a function's scope has a body its defaults come before, so any other starts its body at 0.
export type Scope = {
  type: ScopeType
  upper: Scope | null
  variableScope: Scope
  block: Node
  bodyStart: number
  set: Map<string, Variable>
  references: Reference[]
}

// One pattern eslint-scope binds names through, as a declarator's id or a parameter: what each name in it does, and the reads its defaults and keys make, which come after the pattern's own names.
type Root = {
  bind: (identifier: Node, assignments: NodeOf<'AssignmentPattern'>[]) => void
  deferred: Reference[]
  outer: Reference[] | null
}

type NoneMode = {
  kind: 'none'
}

type ReadMode = {
  kind: 'read'
  buffer: Reference[] | null
}

type PatternMode = {
  kind: 'pattern'
  root: Root
  assignments: NodeOf<'AssignmentPattern'>[]
}

type DeclaratorMode = {
  kind: 'declarator'
  declaration: VariableDeclaration
  buffer: Reference[] | null
}

// How a node is visited, as eslint-scope's referencer would reach it: not at all, as code that reads names, inside a pattern binding names, or as one declarator of a declaration.
type Mode = NoneMode | ReadMode | PatternMode | DeclaratorMode

const variableScopeTypes: ReadonlySet<ScopeType> = new Set([
  'global',
  'module',
  'function',
  'class-field-initializer',
  'class-static-block',
])

const functionTypes: ReadonlySet<string> = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
])

const patternTypes: ReadonlySet<string> = new Set([
  'Identifier',
  'ObjectPattern',
  'ArrayPattern',
  'SpreadElement',
  'RestElement',
  'AssignmentPattern',
])

const annotatedPatternTypes: ReadonlySet<string> = new Set([
  'ArrayPattern',
  'RestElement',
  'AssignmentPattern',
])

const none: Mode = { kind: 'none' }

type Access = Pick<Reference, 'isRead' | 'isWrite'>

const reading: Access = { isRead: true, isWrite: false }
const writing: Access = { isRead: false, isWrite: true }
const updating: Access = { isRead: true, isWrite: true }

// What a read stores, and an update such as `i++`, whose value the code never spells out.
const noValue = null

// A function scope's defaults never see a name its body declares, so a default reading one looks outside the function.
const resolvesIn = (scope: Scope, reference: Reference, variable: Variable): boolean => {
  const { bodyStart } = scope
  const isHidden = reference.identifier.start < bodyStart && variable.defs.every((definition) => definition.name.start > bodyStart)
  return !isHidden
}

// The variable a reference names, from its own scope outward, as eslint-scope resolves it when each scope closes.
export const resolvedOf = (reference: Reference): Variable | null => {
  const { name } = reference.identifier
  for (let scope: Scope | null = reference.from; scope; scope = scope.upper) {
    const variable = scope.set.get(name)
    if (variable && resolvesIn(scope, reference, variable)) return variable
    // A plain function's own `arguments` is a variable eslint-scope declares with no definition in the file.
    if (name === 'arguments' && scope.type === 'function' && scope.block.type !== 'ArrowFunctionExpression') return null
  }

  return null
}

type ScopeWalker = {
  enter: (node: Node, parent: Node, key: string, isRuntime: boolean) => void
  exit: (node: Node, parent: Node, key: string) => void
  scopes: Scope[]
}

// eslint-scope 9.1.2's referencer, driven by a walk that visits every node by oxc's child keys, entering and leaving each.
export const scopeWalker = (program: Program): ScopeWalker => {
  const modes: Mode[] = []
  // The pattern each node opened, whose deferred reads are recorded as the walk leaves it.
  const roots = new Map<Node, Root>()
  // A for-in or for-of declaration writes its names from the loop's right side once the declaration is done.
  const forWrites = new Map<Node, { identifiers: { identifier: Node; isRuntime: boolean }[]; right: Node }>()
  // The value each declared pattern or name is written, by that pattern.
  const inits = new Map<Node, Node | null>()

  // A block's `var` belongs to the variable scope around it, and any other scope to itself.
  const scopeOf = (type: ScopeType, block: Node, upper: Scope | null, around: Scope | null): Scope => {
    const scope: Scope = {
      type,
      upper,
      get variableScope(): Scope {
        return around ?? scope
      },
      block,
      bodyStart: 0,
      set: new Map(),
      references: [],
    }
    return scope
  }

  // The global scope is open from the start, so every node is inside one.
  let current = scopeOf('global', program, null, null)
  const scopes = [current]

  const nest = (type: ScopeType, block: Node): Scope => {
    current = scopeOf(type, block, current, variableScopeTypes.has(type) ? null : current.variableScope)
    scopes.push(current)
    return current
  }

  const define = (scope: Scope, identifier: Node, type: DefinitionType, node: Node, kind?: string): void => {
    if (identifier.type !== 'Identifier') return
    const { name } = identifier
    const definition = { type, name: identifier, node, kind }
    const variable = scope.set.get(name)
    if (variable) variable.defs.push(definition)
    else scope.set.set(name, { name, scope, defs: [definition] })
  }

  let isRuntime: boolean

  const emit = (buffer: Reference[] | null, identifier: Node, access: Access, writeExpr: Node | null, isIdentifierRuntime = isRuntime): void => {
    // eslint-scope skips a name spelled `super`, as a key in a type, as it skips `this`.
    if (identifier.type !== 'Identifier' || identifier.name === 'super') return
    const reference = { identifier, from: current, isRead: access.isRead, isWrite: access.isWrite, writeExpr, isRuntime: isIdentifierRuntime }
    if (buffer) buffer.push(reference)
    else reference.from.references.push(reference)
  }

  const openPattern = (node: Node, outer: Reference[] | null, bind: Root['bind']): Mode => {
    const opened = { bind, deferred: [], outer }
    roots.set(node, opened)
    return { kind: 'pattern', root: opened, assignments: [] }
  }

  const writeDefaults = (outer: Reference[] | null, identifier: Node, assignments: NodeOf<'AssignmentPattern'>[]): void => {
    for (const assignment of assignments) emit(outer, identifier, writing, assignment.right)
  }

  // A pattern's defaults and computed keys are read once the pattern's names are bound, as eslint-scope visits its right-hand nodes last.
  const deferredRead = (opened: Root): Mode => ({ kind: 'read', buffer: opened.deferred })

  // A computed member target's object is read after its key, as eslint-scope queues the key first, so the object's references wait apart until the member is left.
  const heldObjects = new Map<Node, { held: Reference[]; into: Reference[] }>()

  const patternChildMode = (parent: Node, key: string, mode: PatternMode): Mode => {
    // eslint-scope's pattern visitor skips the type annotation of a pattern it has a handler for, where an object pattern's falls to its child walk and binds.
    if (key === 'typeAnnotation' && annotatedPatternTypes.has(parent.type)) return none
    switch (parent.type) {
      case 'AssignmentPattern':
        if (key === 'left') return { ...mode, assignments: [...mode.assignments, parent] }
        return key === 'right' ? deferredRead(mode.root) : none
      case 'Property':
        if (key === 'value') return mode
        return parent.computed ? deferredRead(mode.root) : none
      case 'MemberExpression':
        if (key === 'object') {
          const held: Reference[] = []
          heldObjects.set(parent, { held, into: mode.root.deferred })
          return { kind: 'read', buffer: held }
        }

        return parent.computed ? deferredRead(mode.root) : none
      // A call in a pattern, as a parameter property's decorator, reads its arguments before what its callee reads, as eslint-scope queues them first.
      case 'CallExpression': {
        if (key === 'arguments') return deferredRead(mode.root)
        if (key !== 'callee') return none
        const held: Reference[] = []
        heldObjects.set(parent, { held, into: mode.root.deferred })
        return { ...mode, root: { ...mode.root, deferred: held } }
      }
      case 'Identifier':
        return none
      default:
        return mode
    }
  }

  // The mode a child takes under code read as eslint-scope's referencer reads it, opening a pattern where names are bound.
  const readChildMode = (node: Node, parent: Node, key: string, read: ReadMode): Mode => {
    const { buffer } = read
    switch (parent.type) {
      case 'AssignmentExpression': {
        if (key === 'right') return read
        if (!patternTypes.has(node.type)) return read
        const { right } = parent
        if (parent.operator !== '=') {
          emit(buffer, node, updating, right)
          return none
        }

        return openPattern(node, buffer, (identifier, assignments) => {
          writeDefaults(buffer, identifier, assignments)
          emit(buffer, identifier, writing, right)
        })
      }
      case 'CatchClause':
        if (key === 'body') return read
        return openPattern(node, buffer, (identifier, assignments) => {
          define(current, identifier, 'CatchClause', parent)
          writeDefaults(buffer, identifier, assignments)
        })
      case 'UpdateExpression':
        if (!patternTypes.has(node.type)) return read
        emit(buffer, node, updating, noValue)
        return none
      case 'MemberExpression':
        if (key === 'object') return read
        return parent.computed ? read : none
      case 'Property':
      case 'MethodDefinition':
      case 'PropertyDefinition':
        if (key === 'value') return read
        return key === 'key' && parent.computed ? read : none
      case 'LabeledStatement':
      case 'ClassDeclaration':
      case 'ClassExpression':
        return key === 'superClass' || key === 'body' ? read : none
      case 'VariableDeclaration':
        return { kind: 'declarator', declaration: parent, buffer }
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        if (key === 'body') {
          current.bodyStart = node.start
          return read
        }

        if (key !== 'params') return none
        return openPattern(node, buffer, (identifier, assignments) => {
          define(current, identifier, 'Parameter', parent)
          writeDefaults(buffer, identifier, assignments)
        })
      case 'ForInStatement':
      case 'ForOfStatement': {
        if (key === 'right' || key === 'body') return read
        if (node.type === 'VariableDeclaration') {
          forWrites.set(node, { identifiers: [], right: parent.right })
          return read
        }

        const { right } = parent
        return openPattern(node, buffer, (identifier, assignments) => {
          writeDefaults(buffer, identifier, assignments)
          emit(buffer, identifier, writing, right)
        })
      }
      case 'ExportNamedDeclaration':
        return parent.source ? none : read
      case 'JSXOpeningElement':
        return key === 'typeArguments' ? none : read
      case 'ExportSpecifier':
        return key === 'local' ? read : none
      case 'Identifier':
      case 'MetaProperty':
      case 'BreakStatement':
      case 'ContinueStatement':
      case 'ImportDeclaration':
      case 'ExportAllDeclaration':
        return none
      default:
        return read
    }
  }

  const declaratorChildMode = (node: Node, parent: Node, key: string, mode: DeclaratorMode): Mode => {
    if (key === 'init') return { kind: 'read', buffer: mode.buffer }
    const { declaration } = mode
    const { kind } = declaration
    const init = inits.get(node)
    const writes = forWrites.get(declaration)
    return openPattern(node, mode.buffer, (identifier, assignments) => {
      define(kind === 'var' ? current.variableScope : current, identifier, 'Variable', parent, kind)
      writeDefaults(mode.buffer, identifier, assignments)
      if (init) emit(mode.buffer, identifier, writing, init)
      writes?.identifiers.push({ identifier, isRuntime })
    })
  }

  const childMode = (node: Node, parent: Node, key: string): Mode => {
    const above = modes.at(-1)
    if (!above) return { kind: 'read', buffer: null }
    if (above.kind === 'none') return none
    if (above.kind === 'pattern') return patternChildMode(parent, key, above)
    if (above.kind === 'declarator') return declaratorChildMode(node, parent, key, above)
    return readChildMode(node, parent, key, above)
  }

  // The scopes eslint-scope's handlers open as they reach a node, defining the names a function or class declares.
  const open = (node: Node, parent: Node): void => {
    switch (node.type) {
      case 'Program':
        nest('module', node)
        return
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression': {
        const { id } = node
        if (id && node.type === 'FunctionDeclaration') define(current, id, 'FunctionName', node)
        if (id && node.type === 'FunctionExpression') define(nest('function-expression-name', node), id, 'FunctionName', node)
        nest('function', node)
        return
      }
      case 'ClassDeclaration':
      case 'ClassExpression': {
        const { id } = node
        if (id && node.type === 'ClassDeclaration') define(current, id, 'ClassName', node)
        const scope = nest('class', node)
        if (id) define(scope, id, 'ClassName', node)
        return
      }
      case 'VariableDeclaration':
        for (const { id, init } of node.declarations) inits.set(id, init)
        return
      case 'StaticBlock':
        nest('class-static-block', node)
        return
      case 'CatchClause':
        nest('catch', node)
        return
      case 'BlockStatement':
        if (!functionTypes.has(parent.type)) nest('block', node)
        return
      case 'ForStatement': {
        const { init } = node
        if (init?.type === 'VariableDeclaration' && init.kind !== 'var') nest('for', node)
        return
      }
      case 'ForInStatement':
      case 'ForOfStatement': {
        if (node.left.type === 'VariableDeclaration' && node.left.kind !== 'var') nest('for', node)
        return
      }
    }
  }

  const enter = (node: Node, parent: Node, key: string, isNodeRuntime: boolean): void => {
    isRuntime = isNodeRuntime
    if (node.type === 'ImportSpecifier' || node.type === 'ImportDefaultSpecifier' || node.type === 'ImportNamespaceSpecifier') {
      define(current, node.local, 'ImportBinding', node)
    }

    const mode = childMode(node, parent, key)
    if (mode.kind === 'read') {
      if (parent.type === 'PropertyDefinition' && key === 'value') nest('class-field-initializer', node)
      open(node, parent)
      emit(mode.buffer, node, reading, noValue)
    }

    if (mode.kind === 'pattern') mode.root.bind(node, mode.assignments)
    modes.push(mode)
  }

  const exit = (node: Node, parent: Node, key: string): void => {
    modes.pop()
    const holding = heldObjects.get(node)
    if (holding) {
      holding.into.push(...holding.held)
      heldObjects.delete(node)
    }

    const opened = roots.get(node)
    if (opened) {
      for (const reference of opened.deferred) {
        if (opened.outer) opened.outer.push(reference)
        else reference.from.references.push(reference)
      }
    }

    const writes = forWrites.get(node)
    if (writes) {
      const buffer = null
      for (const { identifier, isRuntime: isIdentifierRuntime } of writes.identifiers) {
        emit(buffer, identifier, writing, writes.right, isIdentifierRuntime)
      }
    }

    while (current.upper && current.block === node) current = current.upper
    // A switch's cases get a scope of their own, opened once its discriminant is read.
    if (key === 'discriminant') nest('switch', parent)
    if (parent.type === 'WithStatement' && key === 'object') nest('with', parent)
  }

  return { enter, exit, scopes }
}
