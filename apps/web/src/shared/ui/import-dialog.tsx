import { useState } from 'react'
import { useT } from '../i18n/index.tsx'
import { readSheetFile } from '../lib/spreadsheet.ts'
import { Button } from './button.tsx'
import { Dialog } from './dialog.tsx'
import { SelectField } from './field.tsx'

export interface ImportField {
  key: string
  label: string
  required?: boolean
  /** Headings that mean this field, in lower case. */
  guesses: string[]
}

/**
 * Brings rows in from a spreadsheet: pick the file, match its columns, send. onImport gets the rows as text
 * keyed by field, and throws with a sentence when a row cannot be read.
 */
export function ImportDialog({
  title,
  hint,
  fields,
  onClose,
  onImport,
}: {
  title: string
  hint: string
  fields: ImportField[]
  onClose: () => void
  onImport: (rows: Record<string, string>[]) => Promise<void>
}) {
  const t = useT('common')
  const [sheet, setSheet] = useState<string[][] | null>(null)
  const [columns, setColumns] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const headings = sheet?.[0] ?? []
  const count = Math.max(0, (sheet?.length ?? 0) - 1)
  const missing = fields.some((f) => f.required && !columns[f.key])

  const choose = async (file: File | undefined) => {
    if (!file) return
    setProblem('')
    try {
      const rows = await readSheetFile(file)
      setSheet(rows)
      const names = (rows[0] ?? []).map((h) => h.trim().toLowerCase())
      setColumns(
        Object.fromEntries(
          fields.map((f) => {
            const at = names.findIndex((n) => f.guesses.includes(n) || n === f.label.toLowerCase())
            return [f.key, at < 0 ? '' : String(at)]
          }),
        ),
      )
    } catch {
      setProblem(t('import.unreadable'))
    }
  }
  const send = async () => {
    if (!sheet) return
    setBusy(true)
    setProblem('')
    try {
      await onImport(
        sheet
          .slice(1)
          .map((row) =>
            Object.fromEntries(
              fields.map((f) => [f.key, columns[f.key] ? (row[Number(columns[f.key])] ?? '') : '']),
            ),
          ),
      )
      onClose()
    } catch (error) {
      setProblem((error as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      description={hint}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button disabled={count === 0 || missing} busy={busy} onClick={send}>
            {t('import.action', { count })}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <label className="grid gap-1.5 text-sm font-medium">
          {t('import.file')}
          <input type="file" accept=".xlsx,.csv" onChange={(e) => choose(e.target.files?.[0])} />
        </label>
        {problem && (
          <p role="alert" className="whitespace-pre-line text-danger">
            {problem}
          </p>
        )}
        {sheet && (
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((f) => (
              <SelectField
                key={f.key}
                label={f.required ? f.label : `${f.label} (${t('optional')})`}
                value={columns[f.key] ?? ''}
                onChange={(e) => setColumns({ ...columns, [f.key]: e.target.value })}
                placeholder={t('import.not_in_file')}
                options={headings.map((h, i) => ({ value: String(i), label: h }))}
              />
            ))}
          </div>
        )}
      </div>
    </Dialog>
  )
}
