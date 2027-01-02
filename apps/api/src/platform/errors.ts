/**
 * An error the person can act on. The code is translated on screen (errors.<code>);
 * the message is the English fallback and goes to the log.
 */
export class AppError extends Error {
  readonly status: number
  readonly code: string
  readonly details: Record<string, unknown> | undefined

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message)
    this.name = 'AppError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export const notFound = (what: string) => new AppError(404, 'not_found', `${what} was not found`, { what })
export const invalid = (code: string, message: string, details?: Record<string, unknown>) =>
  new AppError(422, code, message, details)
export const conflict = (code: string, message: string, details?: Record<string, unknown>) =>
  new AppError(409, code, message, details)
/** Held in some branch, but what was asked for is shared by all of them. */
export const allBranchesNeeded = (permission: string) =>
  new AppError(403, 'all_branches_needed', 'This is shared by all branches', { permission })

export const forbidden = (permission: string) =>
  new AppError(403, 'forbidden', 'You are not allowed to do this', { permission })
export const unauthenticated = () => new AppError(401, 'unauthenticated', 'Please sign in')
