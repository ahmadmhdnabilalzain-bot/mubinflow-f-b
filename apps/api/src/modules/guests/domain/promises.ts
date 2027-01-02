/** A promise is still owed while nobody kept or withdrew it and its last day has not passed. */
export const isOwed = (promise: { state: string; validUntil: string | null }, today: string): boolean =>
  promise.state === 'open' && (promise.validUntil === null || promise.validUntil >= today)
