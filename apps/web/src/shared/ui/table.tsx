import type { ReactNode } from 'react'
import { cx } from '../lib/cx.ts'

export interface Column<T> {
  key: string
  header: string
  cell: (row: T) => ReactNode
  /** Numbers and money line up at the end of the column. */
  align?: 'start' | 'end'
  /** Hidden on narrow screens. Keep the first column and the one people act on. */
  optional?: boolean
}

/** A list of records. Rows open with a click or with Enter on the first cell. */
export function Table<T>({
  caption,
  columns,
  rows,
  rowKey,
  onOpen,
  openLabel,
}: {
  /** Read out by screen readers. */
  caption: string
  columns: Column<T>[]
  rows: T[]
  rowKey: (row: T) => string
  onOpen?: (row: T) => void
  openLabel?: (row: T) => string
}) {
  return (
    <div className="overflow-x-auto rounded-card border border-line bg-surface">
      <table className="w-full border-collapse text-start">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-sm text-ink-soft">
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={cx(
                  'px-4 py-3 font-medium',
                  c.align === 'end' ? 'text-end' : 'text-start',
                  c.optional && 'hidden md:table-cell',
                )}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onOpen ? () => onOpen(row) : undefined}
              className={cx(
                'border-b border-line last:border-0',
                onOpen && 'cursor-pointer hover:bg-sunken/60',
              )}
            >
              {columns.map((c, i) => (
                <td
                  key={c.key}
                  className={cx(
                    'px-4 py-3 align-middle',
                    c.align === 'end' && 'text-end num',
                    c.optional && 'hidden md:table-cell',
                  )}
                >
                  {i === 0 && onOpen ? (
                    <button
                      type="button"
                      className="text-start font-medium hover:underline"
                      aria-label={openLabel?.(row)}
                      onClick={(event) => {
                        event.stopPropagation()
                        onOpen(row)
                      }}
                    >
                      {c.cell(row)}
                    </button>
                  ) : (
                    c.cell(row)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
