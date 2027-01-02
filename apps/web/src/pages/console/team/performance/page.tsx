import { peopleApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { daysAgo, today, useDuration } from '@/features/people/common'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, ExportButton, PageHeader, PrintButton, QueryView, Table, TextField } from '@/shared/ui'

/** A larger bill than others' is the sign of someone who offers more. */
const perBill = (s: { salesFils: number; invoices: number }) =>
  s.invoices ? Math.round(s.salesFils / s.invoices) : 0

export default function PerformancePage() {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const duration = useDuration()
  const [from, setFrom] = useState(() => daysAgo(6))
  const [to, setTo] = useState(today)
  const result = useApi(peopleApi.performance, { query: { from, to }, keepPrevious: true })
  return (
    <>
      <PageHeader
        title={t('perf.title')}
        intro={t('perf.intro')}
        actions={
          <>
            <ExportButton
              fileName={`sales-per-person-${from}-${to}`}
              rows={result.data?.staff ?? []}
              columns={[
                { header: t('staff.name'), value: (s) => localName(s) },
                { header: t('staff.job'), value: (s) => t(`job.${s.job}`) },
                {
                  header: t('perf.hours'),
                  kind: 'number',
                  value: (s) => Math.round(s.workedMinutes / 0.6) / 100,
                },
                { header: t('perf.sales'), kind: 'money', value: (s) => s.salesFils },
                { header: t('perf.invoices'), kind: 'number', value: (s) => s.invoices },
                { header: t('perf.perHour'), kind: 'money', value: (s) => s.perHourFils },
                { header: t('perf.perBill'), kind: 'money', value: (s) => perBill(s) },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <TextField
          label={t('perf.from')}
          type="date"
          value={from}
          onChange={(e) => e.target.value && setFrom(e.target.value)}
        />
        <TextField
          label={t('perf.to')}
          type="date"
          value={to}
          onChange={(e) => e.target.value && setTo(e.target.value)}
        />
      </div>
      <QueryView query={result}>
        {(data) =>
          data.staff.length === 0 && data.days.every((d) => !d.salesFils && !d.labourFils) ? (
            <EmptyState title={t('perf.empty')} />
          ) : (
            <div className="grid gap-6">
              <section>
                <h2 className="mb-2 font-semibold">{t('perf.people')}</h2>
                <Table
                  caption={t('perf.people')}
                  rows={data.staff.toSorted((a, b) => b.perHourFils - a.perHourFils)}
                  rowKey={(s) => s.staffId}
                  columns={[
                    { key: 'name', header: t('staff.name'), cell: localName },
                    {
                      key: 'hours',
                      header: t('perf.hours'),
                      cell: (s) => duration(s.workedMinutes),
                      optional: true,
                    },
                    {
                      key: 'sales',
                      header: t('perf.sales'),
                      cell: (s) => format.amount(s.salesFils),
                      align: 'end',
                    },
                    {
                      key: 'count',
                      header: t('perf.invoices'),
                      cell: (s) => format.number(s.invoices),
                      align: 'end',
                      optional: true,
                    },
                    {
                      key: 'bill',
                      header: t('perf.perBill'),
                      cell: (s) => (s.invoices ? format.amount(perBill(s)) : '—'),
                      align: 'end',
                      optional: true,
                    },
                    {
                      key: 'per',
                      header: t('perf.perHour'),
                      cell: (s) => format.amount(s.perHourFils),
                      align: 'end',
                    },
                  ]}
                />
              </section>
              <section>
                <h2 className="mb-2 font-semibold">
                  {t('perf.days')} · {t('rota.target', { value: format.percent(data.labourTargetBp) })}
                </h2>
                <Table
                  caption={t('perf.days')}
                  rows={data.days.toReversed()}
                  rowKey={(d) => d.date}
                  columns={[
                    { key: 'date', header: t('att.date'), cell: (d) => format.date(d.date) },
                    {
                      key: 'sales',
                      header: t('perf.sales'),
                      cell: (d) => format.amount(d.salesFils),
                      align: 'end',
                    },
                    {
                      key: 'wages',
                      header: t('perf.wages'),
                      cell: (d) => (d.labourFils === null ? '—' : format.amount(d.labourFils)),
                      align: 'end',
                      optional: true,
                    },
                    {
                      key: 'share',
                      header: t('perf.share'),
                      align: 'end',
                      cell: (d) =>
                        d.labourBp === null ? (
                          '—'
                        ) : (
                          <span
                            className={
                              d.labourBp > data.labourTargetBp ? 'font-semibold text-warn' : undefined
                            }
                          >
                            {format.percent(d.labourBp)}
                          </span>
                        ),
                    },
                  ]}
                />
              </section>
            </div>
          )
        }
      </QueryView>
    </>
  )
}
