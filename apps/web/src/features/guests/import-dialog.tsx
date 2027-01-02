import { type GuestImportResult, guestsApi, type ImportRow } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { readSheetFile } from '@/shared/lib/spreadsheet'
import { Button, CheckboxField, Dialog, Field, SelectField, useErrorText, useToast } from '@/shared/ui'

const FIELDS = [
  'name',
  'phone',
  'email',
  'birthday',
  'language',
  'tags',
  'note',
  'companyName',
  'marketing',
] as const
type FieldName = (typeof FIELDS)[number]

/** Headings people commonly use, in both languages. */
const GUESSES: Record<FieldName, RegExp> = {
  name: /name|الاسم|اسم/i,
  phone: /phone|mobile|tel|هاتف|جوال|موبايل/i,
  email: /mail|بريد/i,
  birthday: /birth|dob|ميلاد/i,
  language: /lang|لغة/i,
  tags: /tag|وسم|وسوم/i,
  note: /note|comment|ملاحظ/i,
  companyName: /company|شركة/i,
  marketing: /offer|marketing|consent|عروض|موافق/i,
}

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const toast = useToast()
  const [sheet, setSheet] = useState<string[][] | null>(null)
  const [unreadable, setUnreadable] = useState(false)
  const [columns, setColumns] = useState<Partial<Record<FieldName, number>>>({})
  const [consent, setConsent] = useState(false)
  const [preview, setPreview] = useState<GuestImportResult | null>(null)
  const [busy, setBusy] = useState(false)
  const send = useAction(guestsApi.importRows, { refreshes: [guestsApi.list] })

  const read = async (file: File) => {
    setPreview(null)
    setUnreadable(false)
    try {
      const rows = await readSheetFile(file)
      setSheet(rows)
      const headings = rows[0] ?? []
      setColumns(
        Object.fromEntries(
          FIELDS.flatMap((field) => {
            const at = headings.findIndex((h) => GUESSES[field].test(h))
            return at >= 0 ? [[field, at]] : []
          }),
        ),
      )
    } catch {
      setSheet(null)
      setUnreadable(true)
    }
  }
  const rows: ImportRow[] = (sheet ?? []).slice(1).map((line) => ({
    name: '',
    ...Object.fromEntries(
      FIELDS.flatMap((f) => (columns[f] === undefined ? [] : [[f, line[columns[f]] ?? '']])),
    ),
  }))

  /** The server takes a thousand rows at a time. */
  const run = async (onlyCheck: boolean) => {
    setBusy(true)
    const total: GuestImportResult = { rows: [], created: 0, updated: 0, skipped: 0 }
    try {
      for (let from = 0; from < rows.length; from += 1000) {
        const part = await send.mutateAsync({
          body: { rows: rows.slice(from, from + 1000), preview: onlyCheck, consentConfirmed: consent },
        })
        total.created += part.created
        total.updated += part.updated
        total.skipped += part.skipped
        total.rows.push(...part.rows.map((r) => ({ ...r, row: r.row + from })))
      }
      if (onlyCheck) setPreview(total)
      else {
        toast('done', t('import.done', { created: total.created, updated: total.updated }))
        onClose()
      }
    } catch {
      // The message is shown from the action below.
    } finally {
      setBusy(false)
    }
  }
  const ready = rows.length > 0 && columns.name !== undefined
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={t('import.title')}
      description={t('import.intro')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          {preview ? (
            <Button busy={busy} onClick={() => run(false)} disabled={preview.created + preview.updated === 0}>
              {t('import.action')}
            </Button>
          ) : (
            <Button busy={busy} disabled={!ready} onClick={() => run(true)}>
              {t('import.check')}
            </Button>
          )}
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={t('import.file')} error={unreadable ? t('import.unreadable') : undefined}>
          {(ids) => (
            <input
              {...ids}
              type="file"
              accept=".xlsx,.csv"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void read(file)
              }}
            />
          )}
        </Field>
        {sheet && (
          <>
            <h3 className="font-semibold">{t('import.match')}</h3>
            {FIELDS.map((field) => (
              <SelectField
                key={field}
                label={t(`import.field.${field}`)}
                placeholder={t('import.skip_column')}
                value={columns[field]?.toString() ?? ''}
                options={(sheet[0] ?? []).map((h, i) => ({ value: String(i), label: h || String(i + 1) }))}
                onChange={(e) => {
                  setPreview(null)
                  setColumns((c) => ({
                    ...c,
                    [field]: e.target.value === '' ? undefined : Number(e.target.value),
                  }))
                }}
              />
            ))}
            {columns.marketing !== undefined && (
              <CheckboxField label={t('import.consent')} checked={consent} onChange={setConsent} />
            )}
          </>
        )}
        {preview && (
          <div className="grid gap-1" role="status">
            <p className="font-medium">
              {t('import.summary', {
                created: preview.created,
                updated: preview.updated,
                skipped: preview.skipped,
              })}
            </p>
            <ul className="text-sm text-ink-soft">
              {preview.rows
                .filter((r) => r.problem)
                .slice(0, 30)
                .map((r) => (
                  <li key={r.row}>
                    {t('import.row', { row: r.row + 2, problem: t(`import.problem.${r.problem}`) })}
                  </li>
                ))}
            </ul>
          </div>
        )}
        {send.error && (
          <p className="text-danger" role="alert">
            {errorText(send.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
