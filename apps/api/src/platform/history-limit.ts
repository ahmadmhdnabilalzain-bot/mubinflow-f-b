import { AppError } from './errors.ts'

/**
 * Somebody may be allowed to look back only so far. Any dated question older than that is refused, and a list that
 * would start at the beginning starts at the limit instead.
 */
export function limitHistory(
  fields: ReadonlySet<string>,
  query: Record<string, unknown>,
  days: number,
  today: string,
): Record<string, unknown> {
  const first = new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10)
  const older = (value: unknown, cut: string) => typeof value === 'string' && value !== '' && value < cut
  const tooOld =
    older(query.from, first) ||
    older(query.to, first) ||
    older(query.date, first) ||
    older(query.day, first) ||
    older(query.month, first.slice(0, 7)) ||
    (query.year !== undefined && Number(query.year) < Number(first.slice(0, 4)))
  if (tooOld) {
    throw new AppError(403, 'history_limit', `You can look back ${days} days`, { days })
  }
  return fields.has('from') && !query.from ? { ...query, from: first } : query
}
