import { parseSync } from 'oxc-parser'

export const branches = (path: string, text: string): number => {
  const { program } = parseSync(path, text)
  const types = [...JSON.stringify(program).matchAll(/"type":"(\w+)"/g)].map(([, type]) => type)
  let count = 0
  for (const type of types) {
    if (type === 'IfStatement') count++
  }

  if (count === 0) return 0
  return count
}

export const name = (): string => 'typescript files'
