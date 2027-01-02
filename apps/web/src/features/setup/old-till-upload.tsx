import { type OldTillDay, setupApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { readSheetFile } from '@/shared/lib/spreadsheet'
import { Button, Card, MoneyField, SelectField, useErrorText, useToast } from '@/shared/ui'
import { guessReport, REPORT_COLUMNS, type ReportMatches, readReport } from './old-till-report.ts'

/** Brings in what the old till says about one day: what it sold, from its file, and how it was paid. */
export function OldTillUpload(props: { day: OldTillDay; cashFils: number | null; cardFils: number | null }) {
  const t = useT('setup')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('setup')
  const [sheet, setSheet] = useState<string[][] | null>(null)
  const [matches, setMatches] = useState<ReportMatches>({})
  const [total, setTotal] = useState(props.day.oldFils)
  const [cash, setCash] = useState(props.cashFils)
  const [card, setCard] = useState(props.cardFils)
  const [round, setRound] = useState(0)
  const save = useAction(setupApi.saveOldTill, { refreshes: [setupApi.compareOldTill, setupApi.oldTill] })

  const [headings = [], ...rows] = sheet ?? []
  const report = sheet ? readReport(rows, matches) : null
  const complete = report?.items.every((i) => i.amountFils !== null)
  const sum = complete ? (report?.items.reduce((s, i) => s + (i.amountFils ?? 0), 0) ?? 0) : null
  // A total typed by hand stands; otherwise the file's own lines make it.
  const amount = total ?? sum

  const open = async (file: File | undefined) => {
    if (!file) return
    try {
      const read = await readSheetFile(file)
      setSheet(read)
      setMatches(guessReport(read[0] ?? []))
    } catch {
      toast('error', t('oldtill.file_unread'))
    }
  }

  return (
    <Card title={t('oldtill.bring')}>
      <div className="grid gap-4">
        <p className="text-sm text-ink-soft">{t('oldtill.bring_hint')}</p>
        <label className="grid gap-1 text-sm font-medium">
          {t('oldtill.file')}
          <input
            key={round}
            type="file"
            accept=".csv,.xlsx"
            className="min-h-11 text-sm"
            onChange={(e) => void open(e.target.files?.[0])}
          />
        </label>
        {sheet && (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              {REPORT_COLUMNS.map((column) => (
                <SelectField
                  key={column}
                  label={t(`oldtill.column_${column}`)}
                  value={String(matches[column] ?? '')}
                  onChange={(e) =>
                    setMatches((now) => ({
                      ...now,
                      [column]: e.target.value === '' ? undefined : Number(e.target.value),
                    }))
                  }
                  options={[
                    { value: '', label: '—' },
                    ...headings.map((heading, i) => ({ value: String(i), label: heading || String(i + 1) })),
                  ]}
                />
              ))}
            </div>
            <p role="status">{t('oldtill.lines_read', { count: report?.items.length ?? 0 })}</p>
            {report && report.unread.length > 0 && (
              <p className="text-warn">
                {t('oldtill.lines_unread', { rows: report.unread.slice(0, 20).join(', ') })}
              </p>
            )}
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <MoneyField label={t('oldtill.total')} value={total} onChange={setTotal} />
          <MoneyField label={t('oldtill.cash')} value={cash} onChange={setCash} />
          <MoneyField label={t('oldtill.card')} value={card} onChange={setCard} />
        </div>
        {total === null && sum !== null && sheet && (
          <p className="text-sm text-ink-soft">{t('oldtill.total_of_file', { total: format.money(sum) })}</p>
        )}
        <Button
          busy={save.isPending}
          disabled={amount === null || (sheet !== null && !report?.items.length)}
          onClick={() =>
            save.mutate(
              {
                params: { day: props.day.businessDay },
                body: {
                  amountFils: amount,
                  cashFils: cash,
                  cardFils: card,
                  ...(report ? { items: report.items } : {}),
                },
              },
              {
                onSuccess: () => {
                  // The fields show what is now saved, and the file box is empty for the next one.
                  setTotal(amount)
                  setSheet(null)
                  setRound((n) => n + 1)
                  toast('done', t('oldtill.brought'))
                },
                onError: (e) => toast('error', errorText(e)),
              },
            )
          }
        >
          {t('oldtill.compare')}
        </Button>
      </div>
    </Card>
  )
}
