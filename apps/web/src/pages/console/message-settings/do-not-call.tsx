import { type DoNotCall, inboxApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { Phone } from '@/features/inbox/common'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { readSheetFile } from '@/shared/lib/spreadsheet'
import {
  Button,
  Card,
  EmptyState,
  ExportButton,
  Field,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** The server takes this many at a time. */
const BATCH = 5000

export function DoNotCallList() {
  const t = useT('inbox')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('inbox')
  const list = useApi(inboxApi.doNotCall, { live: ['inbox'] })
  const [number, setNumber] = useState('')
  const [sheet, setSheet] = useState<string[][] | null>(null)
  const [column, setColumn] = useState(0)
  const [unreadable, setUnreadable] = useState(false)
  const [busy, setBusy] = useState(false)
  const refreshes = [inboxApi.doNotCall]
  const add = useAction(inboxApi.addDoNotCall, { refreshes })
  const remove = useAction(inboxApi.removeDoNotCall, { refreshes })

  const addOne = () => {
    add.mutate(
      { body: { numbers: [number], source: 'staff' } },
      {
        onSuccess: (r) => {
          if (r.added) setNumber('')
          else toast('error', t('dnc.not_added'))
        },
      },
    )
  }
  const read = async (file: File) => {
    setUnreadable(false)
    try {
      const rows = await readSheetFile(file)
      setSheet(rows)
      // The column that looks most like phone numbers.
      const looksLike = (i: number) => rows.filter((r) => /^[+\d\s()-]{7,}$/.test(r[i] ?? '')).length
      const scores = (rows[0] ?? []).map((_, i) => looksLike(i))
      setColumn(Math.max(0, scores.indexOf(Math.max(...scores))))
    } catch {
      setSheet(null)
      setUnreadable(true)
    }
  }
  const numbers = (sheet ?? [])
    .map((r) => (r[column] ?? '').trim())
    .filter((v) => /\d{5}/.test(v))
    .map((v) => v.slice(0, 30))
  const importAll = async () => {
    setBusy(true)
    const total = { added: 0, unreadable: 0 }
    try {
      for (let from = 0; from < numbers.length; from += BATCH) {
        const part = await add.mutateAsync({
          body: { numbers: numbers.slice(from, from + BATCH), source: 'list' },
        })
        total.added += part.added
        total.unreadable += part.unreadable
      }
      setSheet(null)
      toast('done', t('dnc.imported', total))
    } catch {
      // Shown below.
    } finally {
      setBusy(false)
    }
  }
  const source = (d: DoNotCall) => t(`dnc.source.${d.source}`)
  const error = add.error ?? remove.error
  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-5">
      <p className="text-ink-soft">{t('dnc.intro')}</p>
      <Card title={t('dnc.add_title')}>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 print:hidden">
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (number.trim()) addOne()
            }}
          >
            <TextField
              label={t('dnc.number')}
              type="tel"
              dir="ltr"
              className="min-w-40 flex-1"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
            />
            <Button type="submit" busy={add.isPending && !busy} disabled={!number.trim()}>
              {t('dnc.add')}
            </Button>
          </form>
          <Field label={t('dnc.file')} error={unreadable ? t('dnc.unreadable') : undefined}>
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
            <div className="flex flex-wrap items-end gap-2">
              <SelectField
                label={t('dnc.column')}
                value={String(column)}
                onChange={(e) => setColumn(Number(e.target.value))}
                options={(sheet[0] ?? []).map((h, i) => ({ value: String(i), label: h || String(i + 1) }))}
              />
              <Button busy={busy} disabled={numbers.length === 0} onClick={importAll}>
                {t('dnc.import', { count: numbers.length })}
              </Button>
            </div>
          )}
          {error && (
            <p role="alert" className="text-danger">
              {errorText(error)}
            </p>
          )}
        </div>
      </Card>
      <QueryView query={list}>
        {({ items, total }) =>
          items.length === 0 ? (
            <EmptyState title={t('dnc.empty')} />
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p>{t('dnc.total', { count: total })}</p>
                <span className="flex gap-2 print:hidden">
                  <ExportButton
                    fileName="do-not-call"
                    rows={items}
                    columns={[
                      { header: t('dnc.number'), value: (d) => d.number },
                      { header: t('dnc.how'), value: source },
                      { header: t('dnc.added'), kind: 'date', value: (d) => d.addedAt },
                    ]}
                  />
                  <PrintButton />
                </span>
              </div>
              <Table
                caption={t('settings.tab.dnc')}
                rows={items}
                rowKey={(d) => d.number}
                columns={[
                  { key: 'number', header: t('dnc.number'), cell: (d) => <Phone number={d.number} /> },
                  { key: 'how', header: t('dnc.how'), cell: source },
                  {
                    key: 'added',
                    header: t('dnc.added'),
                    cell: (d) => format.date(d.addedAt),
                    optional: true,
                  },
                  {
                    key: 'remove',
                    header: '',
                    align: 'end',
                    cell: (d) => (
                      <span className="print:hidden">
                        <Button
                          variant="quiet"
                          size="sm"
                          onClick={() => remove.mutate({ params: { number: d.number } })}
                        >
                          {t('dnc.remove')}
                        </Button>
                      </span>
                    ),
                  },
                ]}
              />
            </div>
          )
        }
      </QueryView>
    </div>
  )
}
