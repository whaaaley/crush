// The outcome mutator's name, which questions read without loading the mutator.
export const outcomeMutatorName = 'Outcome'

// Every wired mutator's name in the order `mutators` lists them, apart from the registry so the record's check reads it without loading a mutator.
export const mutatorNames = [
  'ArithmeticOperator',
  'ArrayDeclaration',
  'ArrowFunction',
  'AssignmentOperator',
  'BlockStatement',
  'BooleanLiteral',
  'ConditionalExpression',
  'EqualityOperator',
  'MethodExpression',
  'ObjectLiteral',
  'Regex',
  'StringLiteral',
  'UnaryOperator',
  'UpdateOperator',
  'AwaitExpression',
  'Coercion',
  'Disposal',
  'EmptyDestructuring',
  'MissingLookup',
  'OddNumber',
  'PrivateBrand',
  'ShortIteration',
  'SwitchDefault',
  'ThrownCall',
  'UnboundCall',
  'YieldValue',
  'NumberLiteral',
  'BitwiseOperator',
  'EmptyReturn',
  'PlainAssignment',
  'PowerOperator',
  'LoopExit',
  'NestedCondition',
  outcomeMutatorName,
  'SyncIteration',
  'OperandDeletion',
] as const

// The name every fork plugin's site is planned under, beside the wired mutators.
export const pluginMutatorName = 'Plugin'
