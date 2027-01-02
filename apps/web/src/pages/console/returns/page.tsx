import {
  type DishReturn,
  RETURN_SOURCES,
  type ReturnGroup,
  type ReturnSource,
  type ReturnsBook,
  returnsApi,
} from '@mubinflow/contracts'
import { useState } from 'react'
import { todayDate } from '@/features/ledger/common'
import { useAction, useApi } from '@/shared/api'
import { fileUrl } from '@/shared/api/client.ts'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Card,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** The mistakes and returns book of one month. */
export default function ReturnsPage() {
  const t = useT('ordering')
  const [month, setMonth] = useState(() => todayDate().slice(0, 7))
  const query = useApi(returnsApi.book, { query: { month }, live: ['ordering'], keepPrevious: true })
  const rows = query.data?.returns ?? []
  const localName = useLocalName()
  return (
    <>
      <PageHeader
        title={t('returns.title')}
        intro={t('returns.intro')}
        actions={
          <div className="flex gap-2">
            <ExportButton
              fileName="came-back"
              rows={rows}
              columns={[
                { header: t('returns.when'), kind: 'datetime', value: (r) => r.at },
                { header: t('returns.order'), value: (r) => r.orderNumber },
                { header: t('returns.dish'), value: localName },
                { header: t('back.how_many'), kind: 'number', value: (r) => r.qty / 1000 },
                { header: t('back.what'), value: (r) => t(`back.problem.${r.problem}`) },
                { header: t('back.where'), value: (r) => t(`back.source.${r.source}`) },
                { header: t('back.done_what'), value: (r) => t(`back.outcome.${r.outcome}`) },
                { header: t('returns.station'), value: (r) => r.stationName ?? '' },
                { header: t('returns.waiter'), value: (r) => r.waiterName ?? '' },
                { header: t('returns.cook'), value: (r) => r.cookName ?? '' },
                { header: t('returns.food_cost'), kind: 'money', value: (r) => r.foodCostFils },
                { header: t('returns.lost'), kind: 'money', value: (r) => r.lostFils },
                { header: t('returns.note'), value: (r) => r.note ?? '' },
              ]}
            />
            <PrintButton />
          </div>
        }
      />
      <div className="mb-4 w-48" data-no-print>
        <TextField
          label={t('returns.month')}
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
      </div>
      <QueryView query={query}>{(book) => <Book book={book} />}</QueryView>
    </>
  )
}

function Book({ book }: { book: ReturnsBook }) {
  const t = useT('ordering')
  const format = useFormat()
  const totals = [
    ['count', String(book.total.count), String(book.before.count)],
    ['food_cost', format.money(book.total.foodCostFils), format.money(book.before.foodCostFils)],
    ['lost', format.money(book.total.lostFils), format.money(book.before.lostFils)],
  ] as const
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {totals.map(([key, now, before]) => (
          <Card key={key} title={t(`returns.${key}`)}>
            <p className="num text-2xl font-semibold" data-testid={`returns-${key}`}>
              {now}
            </p>
            <p className="text-sm text-ink-soft">{t('returns.month_before', { value: before })}</p>
          </Card>
        ))}
      </div>
      {book.returns.some((r) => r.foodCostFils === null) && (
        <p className="text-sm text-ink-soft">{t('returns.cost_unknown')}</p>
      )}
      {book.returns.length === 0 ? (
        <EmptyState title={t('returns.empty')} body={t('returns.empty_hint')} />
      ) : (
        <>
          <Groups title={t('returns.by_dish')} rows={book.byDish} />
          <Groups title={t('back.what')} rows={book.byProblem} label={(key) => t(`back.problem.${key}`)} />
          <Groups title={t('back.where')} rows={book.bySource} label={(key) => t(`back.source.${key}`)} />
          <Groups title={t('returns.station')} rows={book.byStation} />
          <Groups title={t('returns.by_person')} rows={book.byPerson} />
          <Groups
            title={t('returns.by_day_part')}
            rows={book.byDayPart}
            label={(key) => t(`returns.day_part.${key}`)}
          />
          <h2 className="text-lg font-semibold">{t('returns.all')}</h2>
          {book.returns.map((row) => (
            <One key={row.id} row={row} />
          ))}
        </>
      )}
    </div>
  )
}

function Groups({
  title,
  rows,
  label,
}: {
  title: string
  rows: ReturnGroup[]
  /** For groups whose key is a code. */
  label?: (key: string) => string
}) {
  const t = useT('ordering')
  const format = useFormat()
  const localName = useLocalName()
  if (rows.length === 0) return null
  return (
    <section className="grid gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <Table
        caption={title}
        rows={rows}
        rowKey={(r) => r.key}
        columns={[
          {
            key: 'name',
            header: title,
            cell: (r) => (label ? label(r.key) : localName({ name: r.name ?? r.key, nameAr: r.nameAr })),
          },
          { key: 'count', header: t('returns.count'), cell: (r) => r.count },
          { key: 'before', header: t('returns.before'), cell: (r) => r.countBefore },
          { key: 'food', header: t('returns.food_cost'), cell: (r) => format.money(r.foodCostFils) },
          { key: 'lost', header: t('returns.lost'), cell: (r) => format.money(r.lostFils) },
        ]}
      />
    </section>
  )
}

function One({ row }: { row: DishReturn }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const add = useAction(returnsApi.add, { refreshes: [returnsApi.book] })
  const names = [
    row.waiterName && `${t('returns.waiter')}: ${row.waiterName}`,
    row.cookName && `${t('returns.cook')}: ${row.cookName}`,
    `${t('returns.recorded_by')}: ${row.recordedByName}`,
  ].filter(Boolean)
  return (
    <Card title={`${localName(row)} × ${row.qty / 1000} · #${row.orderNumber}`}>
      <div className="grid gap-2">
        <p>
          {t(`back.problem.${row.problem}`)} · {t(`back.outcome.${row.outcome}`)} · {format.dateTime(row.at)}
        </p>
        <p className="text-sm text-ink-soft">{names.join(' · ')}</p>
        {row.note && <p>{row.note}</p>}
        {row.notes
          .filter((n) => n.text)
          .map((n) => (
            <p key={n.id}>
              <span className="font-semibold">{n.byName}:</span> {n.text}
            </p>
          ))}
        {row.photoFileId && (
          <a href={fileUrl(row.photoFileId)} target="_blank" rel="noreferrer" className="underline">
            {t('returns.photo')}
          </a>
        )}
        <div className="w-56" data-no-print>
          <SelectField
            label={t('back.where')}
            value={row.source}
            options={RETURN_SOURCES.map((s) => ({ value: s, label: t(`back.source.${s}`) }))}
            onChange={(e) =>
              add.mutate(
                { params: { id: row.id }, body: { source: e.target.value as ReturnSource } },
                { onError: (error) => toast('error', errorText(error)) },
              )
            }
          />
        </div>
      </div>
    </Card>
  )
}
