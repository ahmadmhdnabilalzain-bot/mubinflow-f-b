import { hashToken } from './crypto.ts'

const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted)
  if (value === null || typeof value !== 'object') return value
  const entries = Object.entries(value).filter(([, v]) => v !== undefined)
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)]))
}

/** One request, as the same text however its fields were ordered: what an approval from elsewhere is good for. */
export const actionHash = (method: string, path: string, body: unknown): string =>
  hashToken(`${method} ${path} ${JSON.stringify(sorted(body ?? null))}`)
