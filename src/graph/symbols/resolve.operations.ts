// Endings the Stryker corpus tries after a relative specifier.
const suffixes = ['', '.ts', '.tsx', '.mts', '.cts', '.js', '/index.ts', '/index.tsx', '/index.js']

// Matches a JavaScript extension a TypeScript source is imported by, as `.js` for `.ts` or `.mjs` for `.mts`.
export const scriptExtensionPattern = /\.([cm]?)js(x?)$/

// Matches a query or hash a specifier carries after its path, as `?raw`, never the `#` opening a package import.
export const querySuffixPattern = /(?!^)[?#].*$/

// A path with its `.` and `..` folders worked out, relative to the project root, or none when it climbs out of the root.
export const normalized = (path: string): string | null => {
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (part === '..' && !parts.length) return null
    if (part === '..') parts.pop()
    else if (part !== '.' && part) parts.push(part)
  }

  return parts.join('/')
}

// Looks up a relative import among the files in the Stryker corpus manifest.
export const resolverOf = (files: ReadonlySet<string>): ((from: string, specifier: string) => string | null) => {
  return (from, written) => {
    if (!written.startsWith('.')) return null
    const specifier = written.replace(querySuffixPattern, '')
    const folder = from.slice(0, from.lastIndexOf('/') + 1)
    const base = normalized(folder + specifier)
    if (base === null) return null
    const candidates = [...suffixes.map((suffix) => base + suffix), base.replace(scriptExtensionPattern, (_, kind: string, jsx: string) => `.${kind}ts${jsx}`)]
    return candidates.find((candidate) => files.has(candidate)) ?? null
  }
}
