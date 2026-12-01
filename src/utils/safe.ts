export type Safe<T, E extends Error = Error> = { data: T; error: null } | { data: null; error: E }

// A thrown value that is no Error, wrapped as one, which a caller tells apart from a real Error, since its stack is the wrap's rather than the throw's.
export class ThrownValue extends Error {}

// A thrown value as text, which a value with no string conversion, as `Object.create(null)`, cannot give, so the wrap never throws in place of the throw it wraps.
const textOf = (thrown: unknown): string => {
  try {
    return String(thrown)
  } catch {
    return 'a thrown value with no text'
  }
}

// Anything can be thrown, so a non-Error is wrapped to give every caller a message and a stack.
// `Error.isError` reads no prototype, so a revoked proxy, whose prototype cannot be read, is told apart without throwing.
const toError = (thrown: unknown): Error => (Error.isError(thrown) ? thrown : new ThrownValue(textOf(thrown), { cause: thrown }))

export const safe = <T>(fn: () => T): Safe<T> => {
  try {
    return { data: fn(), error: null }
  } catch (thrown) {
    return { data: null, error: toError(thrown) }
  }
}

export const safeAsync = async <T>(fn: () => Promise<T> | T): Promise<Safe<T>> => {
  try {
    return { data: await fn(), error: null }
  } catch (thrown) {
    return { data: null, error: toError(thrown) }
  }
}
