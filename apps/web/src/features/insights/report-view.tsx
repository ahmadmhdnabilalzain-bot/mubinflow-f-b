import {
  type CompareWith,
  type InsightQuery,
  type InsightReport,
  insightsApi,
  type ReportKind,
  whyColumns,
} from '@mubinflow/contracts'
import { ArrowDownRight, ArrowUpRight, FileDown } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { CameraButton } from '@/features/cameras/camera-button'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import {
  Button,
  ChipGroup,
  EmptyState,
  ExportButton,
  LinkButton,
  PrintButton,
  QueryView,
  SelectField,
} from '@/shared/ui'
import { ColumnChart } from './charts.tsx'
import { saveCsv } from './csv.ts'
import { FeesCard } from './fees.tsx'
import { useReportFilter } from './filters.tsx'
import { changeBp, useReportText } from './format.ts'

import { usePrinting } from './printing.ts'
import { type Why, WhyButton } from './why.tsx'

/** A row of the report by day is named by its date. */
const isDay = (name: string | null) => /^\d{4}-\d{2}-\d{2}$/.test(name ?? '')

/** A screen shows this many rows. Excel, CSV and paper have them all. */
const SHOWN = 500
/** Reports whose rows follow an order worth a picture, with the column drawn. */
const CHARTED: Partial<Record<ReportKind, string>> = {
  days: 'net',
  hours: 'net',
  weekdays: 'net',
  prime: 'prime',
}
const GROUPED: readonly ReportKind[] = ['items', 'sections', 'brands', 'profit_dishes', 'profit_channels']
const PROFIT: readonly ReportKind[] = ['profit_dishes', 'profit_channels']

export function ReportView({
  kind,
  extra,
  heading,
}: {
  kind: ReportKind
  /** More of the question than the filter bar asks, and what to call the first column then. */
  extra?: Partial<InsightQuery>
  heading?: string
}) {
  const t = useT('insights')
  const filter = useReportFilter()
  const [group, setGroup] = useState<'food' | 'drinks' | ''>('')
  const [hour, setHour] = useState('')
  const { can } = useSession()
  const query = useApi(insightsApi.report, {
    params: { report: kind },
    query: {
      ...filter.query,
      ...extra,
      ...(group && GROUPED.includes(kind) ? { group } : {}),
      ...(hour && GROUPED.includes(kind) ? { hour: Number(hour) } : {}),
    },
    keepPrevious: true,
    live: ['tax', 'ordering'],
  })
  return (
    <>
      {filter.bar}
      {GROUPED.includes(kind) && (
        <div className="mb-4 flex flex-wrap items-end gap-3" data-no-print>
          <ChipGroup
            label={t('filter.group')}
            value={[group || 'all']}
            onChange={(v) => {
              const next = v.find((x) => x !== (group || 'all'))
              if (next) setGroup(next === 'all' ? '' : (next as 'food' | 'drinks'))
            }}
            options={(['all', 'food', 'drinks'] as const).map((g) => ({ value: g, label: t(`group.${g}`) }))}
          />
          <div className="w-44">
            <SelectField
              label={t('filter.hour')}
              value={hour}
              onChange={(e) => setHour(e.target.value)}
              options={[
                { value: '', label: t('filter.all_day') },
                ...Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${h}:00` })),
              ]}
            />
          </div>
        </div>
      )}
      {PROFIT.includes(kind) && can('insights.manage_alerts') && <FeesCard />}
      <QueryView query={query}>
        {(report) => (
          <Report
            report={report}
            compare={filter.query.compare}
            heading={heading}
            asked={{
              from: report.range.from,
              to: report.range.to,
              report: kind,
              ...(filter.query.branchId ? { branchId: filter.query.branchId } : {}),
              ...(extra?.by ? { by: extra.by } : {}),
              ...(extra?.channel ? { channel: extra.channel } : {}),
              ...(group && GROUPED.includes(kind) ? { group } : {}),
              ...(hour && GROUPED.includes(kind) ? { hour: Number(hour) } : {}),
            }}
          />
        )}
      </QueryView>
    </>
  )
}

function Report({
  report,
  compare,
  heading,
  asked,
}: {
  report: InsightReport
  compare: CompareWith
  heading?: string | undefined
  /** The question the report answers, for asking why a figure is what it is. */
  asked: Omit<Why, 'column' | 'key'>
}) {
  const t = useT('insights')
  const format = useFormat()
  const text = useReportText()
  const printing = usePrinting()
  const kind = report.report
  const charted = CHARTED[kind]
  const chartAt = report.columns.findIndex((c) => c.key === charted)

  if (report.rows.length === 0) {
    // No cancelled item or refund is good news, and says nothing about sales.
    if (kind === 'voids' || kind === 'discounts' || kind === 'refunds') {
      return <EmptyState title={t(`report.empty_${kind}`)} />
    }
    return (
      <EmptyState
        title={t('report.empty')}
        body={t('report.empty_body')}
        action={<LinkButton to="/pos">{t('report.empty_action')}</LinkButton>}
      />
    )
  }
  const name = `${kind}-${report.range.from}-${report.range.to}`
  const sheet = [
    {
      header: heading ?? t(`report.${kind}`),
      // Days go into the sheet as dates, not as the words the screen shows.
      kind: report.rows.every((r) => isDay(r.name)) ? ('date' as const) : ('text' as const),
      value: (row: InsightReport['rows'][number]) => (isDay(row.name) ? row.name : text.rowName(kind, row)),
    },
    ...report.columns.map((column, i) => ({
      header:
        column.kind === 'money'
          ? t('report.in_aed', { column: text.title(column.key) })
          : text.title(column.key),
      kind:
        column.kind === 'money'
          ? ('money' as const)
          : column.kind === 'time'
            ? ('datetime' as const)
            : column.kind === 'text'
              ? ('text' as const)
              : ('number' as const),
      value: (row: InsightReport['rows'][number]) => text.raw(column, row.values[i] ?? null),
    })),
  ]
  const csvRows = [
    sheet.map((c) => c.header),
    ...report.rows.map((row) =>
      sheet.map((c) => {
        const value = c.value(row) ?? null
        return 'kind' in c && c.kind === 'money' && typeof value === 'number' ? value / 100 : value
      }),
    ),
  ]
  const shown = printing ? report.rows : report.rows.slice(0, SHOWN)

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">
          {report.previousRange
            ? t('report.compared', {
                from: format.date(report.previousRange.from),
                to: format.date(report.previousRange.to),
              })
            : t('report.money_note')}
        </p>
        <div className="flex gap-2" data-no-print>
          <ExportButton fileName={name} columns={sheet} rows={report.rows} />
          <Button
            variant="secondary"
            icon={<FileDown className="size-4" aria-hidden />}
            onClick={() => saveCsv(name, csvRows)}
          >
            {t('report.csv')}
          </Button>
          <PrintButton />
        </div>
      </div>
      {compare === 'holiday' && !report.previousRange && (
        <p className="text-sm text-ink-soft" role="status">
          {t('report.no_holiday')}
        </p>
      )}
      {report.costIncomplete && (
        <p className="rounded-card border border-line bg-warn-soft p-3 text-sm text-warn" role="status">
          {t('report.cost_incomplete')}
        </p>
      )}
      {chartAt >= 0 && report.rows.length > 1 && (
        <div className="rounded-card border border-line bg-surface p-4" data-no-print>
          <ColumnChart
            title={text.title(charted as string)}
            {...(report.previousRange
              ? { legend: { now: t('report.now'), before: t('report.before') } }
              : {})}
            points={report.rows.slice(0, 62).map((row, i, all) => {
              const value = (row.values[chartAt] as number) ?? 0
              const before = row.previous?.[chartAt] as number | undefined
              const label = text.rowName(kind, row)
              return {
                key: row.key,
                // Every label on few columns, every few on many.
                label:
                  all.length <= 12 || i % Math.ceil(all.length / 8) === 0
                    ? shortLabel(kind, row.key, label)
                    : '',
                value,
                ...(report.previousRange ? { before: before ?? 0 } : {}),
                detail: `${label}: ${format.money(value)}${before === undefined ? '' : ` · ${t('report.was', { value: format.money(before) })}`}`,
              }
            })}
          />
        </div>
      )}
      {/* A wide report scrolls sideways on a phone, so the keyboard must be able to reach it. */}
      <section
        aria-label={t('report.table', { name: heading ?? t(`report.${kind}`) })}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region needs the keyboard
        tabIndex={0}
        className="overflow-x-auto rounded-card border border-line bg-surface"
      >
        <table className="w-full border-collapse text-start">
          <caption className="sr-only">{heading ?? t(`report.${kind}`)}</caption>
          <thead>
            <tr className="border-b border-line text-sm text-ink-soft">
              <th scope="col" className="px-3 py-2.5 text-start font-medium">
                {heading ?? t(`report.${kind}`)}
              </th>
              {report.columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={cx(
                    'px-3 py-2.5 font-medium',
                    column.kind === 'text' || column.kind === 'time' ? 'text-start' : 'text-end',
                  )}
                >
                  {text.title(column.key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.key} className="border-b border-line last:border-0">
                <th scope="row" className="px-3 py-2.5 text-start font-medium">
                  {text.rowName(kind, row)}
                  {(kind === 'voids' || kind === 'refunds') && (
                    <span className="ms-2 print:hidden">
                      <CameraButton event={{ about: kind === 'voids' ? 'void' : 'refund', ref: row.key }} />
                    </span>
                  )}
                </th>
                {report.columns.map((column, i) => (
                  <Cell
                    key={column.key}
                    report={report}
                    index={i}
                    value={row.values[i] ?? null}
                    before={row.previous?.[i]}
                    why={{
                      query: { ...asked, column: column.key, key: row.key },
                      of: text.rowName(kind, row),
                    }}
                  />
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-line font-semibold">
              <th scope="row" className="px-3 py-2.5 text-start">
                {t('report.total')}
              </th>
              {report.columns.map((column, i) => (
                <Cell
                  key={column.key}
                  report={report}
                  index={i}
                  value={report.totals[i] ?? null}
                  before={report.previousTotals?.[i]}
                  total
                  why={{ query: { ...asked, column: column.key }, of: t('report.total') }}
                />
              ))}
            </tr>
          </tfoot>
        </table>
      </section>
      {report.rows.length > shown.length && (
        <p className="text-sm text-ink-soft">{t('report.more', { count: report.rows.length - SHOWN })}</p>
      )}
    </div>
  )
}

function shortLabel(kind: ReportKind, key: string, label: string): string {
  if (kind === 'days') return String(Number(key.slice(8)))
  if (kind === 'hours') return String(Number(key))
  return label.slice(0, 3)
}

function Cell({
  report,
  index,
  value,
  before,
  total = false,
  why,
}: {
  report: InsightReport
  index: number
  value: number | string | null
  before: number | string | null | undefined
  total?: boolean
  why: { query: Why; of: string }
}) {
  const t = useT('insights')
  const format = useFormat()
  const text = useReportText()
  const column = report.columns[index] as InsightReport['columns'][number]
  const words = column.kind === 'text' || column.kind === 'time'
  const change =
    !words && typeof value === 'number' && typeof before === 'number'
      ? column.kind === 'percent'
        ? value - before
        : changeBp(value, before)
      : null
  return (
    <td
      className={cx(
        'px-3 py-2.5 align-top',
        words ? 'text-start' : 'text-end num',
        total && value === null && 'text-ink-soft',
      )}
    >
      {total && value === null ? (
        ''
      ) : typeof value === 'number' &&
        value !== 0 &&
        whyColumns(report.report, why.query.by).includes(column.key) ? (
        <WhyButton
          why={why.query}
          title={`${why.of} · ${text.title(column.key)}`}
          label={`${text.title(column.key)}, ${why.of}: ${text.cell(column, value)}`}
        >
          {text.cell(column, value)}
        </WhyButton>
      ) : (
        text.cell(column, value)
      )}
      {change !== null && change !== 0 && (
        <span className="flex items-center justify-end gap-0.5 text-xs font-normal text-ink-soft">
          {change > 0 ? (
            <ArrowUpRight className="size-3" aria-hidden />
          ) : (
            <ArrowDownRight className="size-3" aria-hidden />
          )}
          <span className="sr-only">{t(change > 0 ? 'report.up' : 'report.down')}</span>
          {format.percent(Math.abs(change))}
        </span>
      )}
    </td>
  )
}
