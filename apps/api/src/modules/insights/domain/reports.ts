import type { InsightColumn, InsightRow } from '@mubinflow/contracts'

/** The shape every report is built in, whatever it is about. */
export interface Draft {
  key: string
  name?: string | null
  nameAr?: string | null
  code?: string | null
  values: (number | string | null)[]
}

export const basisPoints = (part: number, whole: number): number | null =>
  whole === 0 ? null : Math.round((part * 10_000) / whole)

export const ratio = (part: number, whole: number): number => (whole === 0 ? 0 : Math.round(part / whole))

/**
 * Puts each row of the earlier period beside the row of the same thing. keyOf turns an earlier key into the current one,
 * which matters for reports by day.
 */
export function besides(
  current: readonly Draft[],
  previous: readonly Draft[] | null,
  keyOf: (key: string) => string = (k) => k,
): InsightRow[] {
  const earlier = new Map(previous?.map((row) => [keyOf(row.key), row]))
  return current.map((row) => ({
    key: row.key,
    name: row.name ?? null,
    nameAr: row.nameAr ?? null,
    code: row.code ?? null,
    values: row.values,
    previous: earlier.get(row.key)?.values ?? null,
  }))
}

export const columns = (list: readonly (readonly [string, InsightColumn['kind']])[]): InsightColumn[] =>
  list.map(([key, kind]) => ({ key, kind }))

/** Adds up the columns that can be added. Shares and averages are worked out by the report itself. */
export function sumColumns(
  kinds: readonly InsightColumn[],
  rows: readonly Draft[],
): (number | string | null)[] {
  return kinds.map((column, i) =>
    column.kind === 'text' || column.kind === 'time' || column.kind === 'percent'
      ? null
      : rows.reduce(
          (sum, row) => sum + (typeof row.values[i] === 'number' ? (row.values[i] as number) : 0),
          0,
        ),
  )
}
