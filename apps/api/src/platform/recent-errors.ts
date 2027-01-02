/**
 * The last requests that failed on this server, for the log bundle support is given. Only where and what kind: a
 * message can quote a name or a number from the request, so no message is kept.
 */
export interface RecentError {
  at: string
  method: string
  route: string
  name: string
  code: string | null
}

const KEEP = 100
const recent: RecentError[] = []

export function noteError(error: RecentError): void {
  recent.push(error)
  if (recent.length > KEEP) recent.shift()
}

export const recentErrors = (): readonly RecentError[] => recent

/** Takes out what could name a person from a line a tool wrote: addresses, numbers, user folders, quoted text. */
export const withoutPeople = (text: string): string =>
  text
    .replace(/[^\s@"']+@[^\s@"']+\.[^\s@"']+/g, '<email>')
    .replace(/(\/home\/|\/Users\/|\\Users\\)[^/\\\s]+/g, '$1<user>')
    .replace(/"[^"]*"|'[^']*'/g, '<text>')
    .replace(/\+?\d[\d -]{7,}\d/g, '<number>')
