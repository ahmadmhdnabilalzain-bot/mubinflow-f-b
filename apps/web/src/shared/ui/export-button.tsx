import { Download, Printer } from 'lucide-react'
import { useState } from 'react'
import { useT } from '../i18n/index.tsx'
import { type SheetColumn, saveSheet } from '../lib/spreadsheet.ts'
import { Button } from './button.tsx'

/** Excel file of exactly the rows on the page, so the file always matches the screen. */
export function ExportButton<T>({
  fileName,
  columns,
  rows,
}: {
  fileName: string
  columns: SheetColumn<T>[]
  rows: T[]
}) {
  const t = useT('common')
  const [busy, setBusy] = useState(false)
  return (
    <Button
      variant="secondary"
      busy={busy}
      disabled={rows.length === 0}
      icon={<Download className="size-4" aria-hidden />}
      onClick={() => {
        setBusy(true)
        saveSheet(fileName, columns, rows).finally(() => setBusy(false))
      }}
    >
      {t('export')}
    </Button>
  )
}

/** Prints the page or saves it as PDF. Menus and buttons are left out of the print by themselves. */
export function PrintButton() {
  const t = useT('common')
  return (
    <Button
      variant="secondary"
      icon={<Printer className="size-4" aria-hidden />}
      onClick={() => window.print()}
    >
      {t('print')}
    </Button>
  )
}
