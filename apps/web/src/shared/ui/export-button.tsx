import { Download, Printer } from 'lucide-react'
import { useState } from 'react'
import { useT } from '../i18n/index.tsx'
import { type SheetColumn, saveSheet } from '../lib/spreadsheet.ts'
import { Button } from './button.tsx'
import { useToast } from './feedback.tsx'

/** Excel file of what the page lists. A page that shows a part at a time passes `all`, so that the file is complete. */
export function ExportButton<T>({
  fileName,
  columns,
  rows,
  all,
}: {
  fileName: string
  columns: SheetColumn<T>[]
  rows: T[]
  all?: () => Promise<T[]>
}) {
  const t = useT('common')
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  return (
    <Button
      variant="secondary"
      busy={busy}
      disabled={rows.length === 0}
      icon={<Download className="size-4" aria-hidden />}
      onClick={() => {
        setBusy(true)
        Promise.resolve(all ? all() : rows)
          .then((complete) => saveSheet(fileName, columns, complete))
          .catch(() => toast('error', t('export_failed')))
          .finally(() => setBusy(false))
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
