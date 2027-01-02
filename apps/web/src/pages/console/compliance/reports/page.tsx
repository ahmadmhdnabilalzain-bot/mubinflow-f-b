import { complianceApi, REPORT_GROUPS, type ShelfRow } from '@mubinflow/contracts'
import { Link } from 'react-router'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, PageHeader, PrintButton, QueryView, useErrorText } from '@/shared/ui'

const TONES = { done: 'good', late: 'danger', due: 'warn', no_date: 'warn', when_asked: 'neutral' } as const

export default function ReportShelfPage() {
  const t = useT('compliance')
  const errorText = useErrorText('compliance')
  const shelf = useApi(complianceApi.reportShelf, { live: ['compliance', 'tax'] })
  const mark = useAction(complianceApi.markReport, { refreshes: [complianceApi.reportShelf] })
  return (
    <>
      <PageHeader title={t('shelf.title')} intro={t('shelf.intro')} actions={<PrintButton />} />
      {mark.error && (
        <p role="alert" className="mb-3 text-danger">
          {errorText(mark.error)}
        </p>
      )}
      <QueryView query={shelf}>
        {(rows) => (
          <div className="grid gap-6">
            {REPORT_GROUPS.filter((g) => rows.some((r) => r.group === g)).map((group) => (
              <section key={group} aria-labelledby={`shelf-${group}`}>
                <h2 id={`shelf-${group}`} className="mb-2 text-lg font-semibold">
                  {t(`shelf.group.${group}`)}
                </h2>
                <ul className="grid gap-3 lg:grid-cols-2">
                  {rows
                    .filter((r) => r.group === group)
                    .map((row) => (
                      <Report
                        key={row.key}
                        row={row}
                        busy={mark.isPending}
                        onMark={(done) =>
                          mark.mutate({ params: { key: row.key }, body: { period: row.period ?? '', done } })
                        }
                      />
                    ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </QueryView>
    </>
  )
}

function Report({ row, busy, onMark }: { row: ShelfRow; busy: boolean; onMark: (done: boolean) => void }) {
  const t = useT('compliance')
  const format = useFormat()
  return (
    <li className="grid content-start gap-2 rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="me-auto font-semibold">{t(`shelf.report.${row.key}.name`)}</h3>
        <Badge tone={TONES[row.status]}>{t(`shelf.status.${row.status}`)}</Badge>
      </div>
      <p className="text-sm">{t(`shelf.report.${row.key}.what`)}</p>
      <p className="text-sm text-ink-soft">
        {t('shelf.for', { whom: t(`shelf.report.${row.key}.whom`) })} · {t(`shelf.goes.${row.goes}`)}
      </p>
      {row.period && (
        <p className="text-sm">
          {[
            t('shelf.period', { period: periodText(row.period, format.date) }),
            row.dueOn ? t('shelf.due_by', { date: format.date(row.dueOn) }) : t('shelf.ask_date'),
            row.doneByName && t('shelf.done_by', { name: row.doneByName }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Link
          to={`/${row.page}`}
          className="inline-flex min-h-11 items-center rounded-control border border-line px-4 font-medium hover:bg-sunken"
        >
          {t('shelf.open', { name: t(`shelf.report.${row.key}.name`) })}
        </Link>
        {row.canMark && row.period && (
          <Button variant="quiet" busy={busy} onClick={() => onMark(row.status !== 'done')}>
            {t(row.status === 'done' ? 'shelf.untick' : 'shelf.tick')}
          </Button>
        )}
      </div>
    </li>
  )
}

/** A month, a year end or the days of a tax period, as the reader writes them. */
function periodText(period: string, date: (d: string) => string): string {
  if (period.includes('/')) return period.split('/').map(date).join(' – ')
  return period.length === 7 ? period : date(period)
}
