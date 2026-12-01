import { parseSync } from 'oxc-parser'

export const hasBranch = (path: string, text: string): boolean => {
  const { program } = parseSync(path, text)
  const types = [...JSON.stringify(program).matchAll(/"type":"(\w+)"/g)].map(([, type]) => type)
  for (const type of types) {
    if (type === 'IfStatement') return true
  }

  return false
}

export const name = (): string => 'typescript files'
