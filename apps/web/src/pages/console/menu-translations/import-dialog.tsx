import type { TranslationInput, TranslationRow } from '@mubinflow/contracts'
import { useState } from 'react'
import { useT } from '@/shared/i18n'
import { Button, Dialog, SelectField } from '@/shared/ui'

const keyOf = (row: TranslationRow) => `${row.kind}:${row.id}`

/** The person says which column is which; lines are matched by their key, or else by the English name. */
export function ImportDialog({
  sheet,
  rows,
  busy,
  onImport,
  onClose,
}: {
  sheet: string[][]
  rows: TranslationRow[]
  busy: boolean
  onImport: (texts: TranslationInput[]) => void
  onClose: () => void
}) {
  const t = useT('catalog')
  const [header = [], ...lines] = sheet
  const guess = (words: string[], fallback: number) => {
    const found = header.findIndex((h) => words.includes(h.trim().toLowerCase()))
    return String(found < 0 ? Math.min(fallback, header.length - 1) : found)
  }
  const [from, setFrom] = useState(() => guess(['key', 'english'], 0))
  const [name, setName] = useState(() => guess(['translation', 'name'], 3))
  const [description, setDescription] = useState(() => guess(['translated description', 'description'], 4))
  const byKey = new Map(rows.map((r) => [keyOf(r), r]))
  const byName = new Map(rows.map((r) => [r.name.trim().toLowerCase(), r]))
  const texts = lines.flatMap((line) => {
    const wanted = (line[Number(from)] ?? '').trim()
    const row = byKey.get(wanted) ?? byName.get(wanted.toLowerCase())
    const text = (line[Number(name)] ?? '').trim()
    if (!row || !text) return []
    const about = (line[Number(description)] ?? '').trim()
    return [{ kind: row.kind, id: row.id, name: text, description: row.description ? about || null : null }]
  })
  const options = header.map((h, i) => ({ value: String(i), label: h || String(i + 1) }))
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('translations.import')}
      footer={
        <Button busy={busy} disabled={texts.length === 0} onClick={() => onImport(texts)}>
          {t('translations.import_do', { count: texts.length })}
        </Button>
      }
    >
      <div className="grid gap-4">
        <SelectField
          label={t('translations.column_key')}
          options={options}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <SelectField
          label={t('translations.column_name')}
          options={options}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <SelectField
          label={t('translations.column_description')}
          options={options}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <p className="text-ink-soft">{t('translations.import_hint')}</p>
      </div>
    </Dialog>
  )
}
