export class CrushError extends Error {
  constructor(message: string) {
    super(message)
    this.name = this.constructor.name
  }
}

export const failed = (message: string): { data: null; error: CrushError } => ({ data: null, error: new CrushError(message) })

// Hands a failure to Vitest, which learns that a runner module or hook failed only from a throw, so this is the one place crush throws one.
// The binding names its type, so TypeScript narrows past a call to it as it does past a throw.
export const thrownToVitest: (error: Error) => never = (error) => {
  throw error
}
