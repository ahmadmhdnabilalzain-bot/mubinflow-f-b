import { type Fils, UAE_OFFSET_MINUTES } from '@mubinflow/core'

export interface SheetColumn<T> {
  header: string
  /**
   * Money stays in fils here and becomes a dirham number with two decimals in the file. Dates and moments are given as
   * the server sends them, so that Excel can sort and filter them: never as words already written for the screen.
   */
  kind?: 'text' | 'number' | 'money' | 'date' | 'datetime' | 'time'
  value: (row: T) => string | number | null | undefined
  width?: number
}

const MOMENTS = { date: 'yyyy-mm-dd', datetime: 'yyyy-mm-dd hh:mm', time: 'hh:mm' } as const

/** Excel has no time zones: a moment is written as the clock in the UAE showed it. */
const inTheUae = (value: string) => new Date(Date.parse(value) + UAE_OFFSET_MINUTES * 60_000)

/** Saves rows as an Excel file. The library is only loaded when someone exports. */
export async function saveSheet<T>(fileName: string, columns: SheetColumn<T>[], rows: T[]): Promise<void> {
  const { default: write } = await import('write-excel-file/browser')
  await write<T>(rows, {
    // The library's worker is made from a blob, which the page's content policy refuses: the export never ended.
    // Spread, because the library reads it but its types do not name it.
    ...{ worker: false },
    // An Arabic sheet reads from the right, like the screen it came from.
    rightToLeft: document.documentElement.dir === 'rtl',
    columns: columns.map((c) => ({
      header: { value: c.header, fontWeight: 'bold' as const },
      width: c.width ?? (c.kind === 'text' || !c.kind ? 28 : 14),
      cell: (row: T) => {
        const value = c.value(row)
        if (value === null || value === undefined) return null
        if (c.kind === 'money') return { value: (value as Fils) / 100, type: Number, format: '#,##0.00' }
        if (c.kind === 'date' || c.kind === 'datetime' || c.kind === 'time') {
          if (value === '') return null
          // A plain day has no time of day to move.
          const moment =
            c.kind === 'date' && String(value).length === 10 ? new Date(value) : inTheUae(String(value))
          return { value: moment, type: Date, format: MOMENTS[c.kind] }
        }
        return value
      },
    })),
  }).toFile(`${fileName}.xlsx`)
}

/**
 * Reads the first sheet of an Excel file, or a CSV file, into rows of text. The first row holds the headings.
 * Match headings to fields on the page, then send the rows through the normal contract, which checks them.
 */
export async function readSheetFile(file: File): Promise<string[][]> {
  if (/\.csv$/i.test(file.name)) return parseCsv(await file.text())
  const { readSheet } = await import('read-excel-file/browser')
  const rows = await readSheet(file)
  return rows.map((row) =>
    row.map((cell) =>
      cell === null ? '' : cell instanceof Date ? cell.toISOString().slice(0, 10) : String(cell).trim(),
    ),
  )
}

/** CSV with quotes, commas or semicolons, and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '')
  const firstLine = clean.split('\n', 1)[0] ?? ''
  const separator = firstLine.split(';').length > firstLine.split(',').length ? ';' : ','
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  const endCell = () => {
    rows.at(-1)?.push(cell.trim())
    cell = ''
  }
  for (let i = 0; i < clean.length; i++) {
    const char = clean[i]
    if (quoted) {
      if (char === '"' && clean[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === separator) endCell()
    else if (char === '\n') {
      endCell()
      rows.push([])
    } else if (char !== '\r') cell += char
  }
  endCell()
  return rows.filter((row) => row.some((c) => c !== ''))
}
