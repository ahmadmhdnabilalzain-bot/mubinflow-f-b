import { insightsApi, type SeatsAnswer } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, EmptyState, ExportButton, LinkButton, QueryView, Table } from '@/shared/ui'
import { useReportFilter } from './filters.tsx'

/** What a seat earns: by table, area, and day and hour. Says which table nobody wants. */
export function SeatsView() {
  const t = useT('insights')
  const localName = useLocalName()
  const { me, branch } = useSession()
  const filter = useReportFilter('insights.view', { comparable: false })
  // Seats are of one place: without a choice it is the branch the person is in.
  const branchId = filter.query.branchId ?? branch.id
  const shown = me.branches.find((b) => b.id === branchId)
  const query = useApi(insightsApi.seats, {
    query: { from: filter.query.from, to: filter.query.to, branchId },
    keepPrevious: true,
  })
  return (
    <>
      {filter.bar}
      {me.branches.length > 1 && shown && (
        <p className="mb-3 text-ink-soft">{t('seats.of', { branch: localName(shown) })}</p>
      )}
      <QueryView query={query}>{(data) => <Seats data={data} />}</QueryView>
    </>
  )
}

function Seats({ data }: { data: SeatsAnswer }) {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  if (data.tables.length === 0) {
    return (
      <EmptyState
        title={t('seats.no_tables')}
        body={t('seats.no_tables_body')}
        action={<LinkButton to="/floor">{t('seats.open_floor')}</LinkButton>}
      />
    )
  }
  if (data.days === 0) return <EmptyState title={t('report.empty')} body={t('report.empty_body')} />
  const areaName = (id: string) => {
    const area = data.areas.find((a) => a.id === id)
    return area ? localName(area) : ''
  }
  const weekday = (n: number) => t(`code.${n}` as 'code.1')
  const weak = data.tables.filter((x) => x.weak)
  return (
    <div className="grid gap-4 lg:max-w-4xl">
      <p className="text-sm text-ink-soft">{t('seats.basis', { count: data.days })}</p>
      {weak.length > 0 && (
        <p className="rounded-card border border-line bg-warn-soft p-3 text-warn" role="status">
          {t('seats.weak', { tables: weak.map((x) => x.name).join(', ') })}
        </p>
      )}
      <div>
        <ExportButton
          fileName={`seats-${data.from}-${data.to}`}
          rows={data.tables}
          columns={[
            { header: t('seats.table'), value: (r) => r.name },
            { header: t('seats.area'), value: (r) => areaName(r.areaId) },
            { header: t('seats.seats'), value: (r) => r.seats, kind: 'number' },
            { header: t('col.bills'), value: (r) => r.bills, kind: 'number' },
            { header: t('col.covers'), value: (r) => r.guests, kind: 'number' },
            { header: t('col.net'), value: (r) => r.netFils, kind: 'money' },
            { header: t('seats.per_seat'), value: (r) => r.perSeatDayFils, kind: 'money' },
          ]}
        />
      </div>
      <Table
        caption={t('seats.by_table')}
        rows={data.tables}
        rowKey={(r) => r.id}
        columns={[
          {
            key: 'table',
            header: t('seats.table'),
            cell: (r) => (
              <>
                <bdi>{r.name}</bdi> <span className="text-sm text-ink-soft">{areaName(r.areaId)}</span>
                {r.weak && <Badge tone="warn">{t('seats.weak_short')}</Badge>}
              </>
            ),
          },
          { key: 'seats', header: t('seats.seats'), align: 'end', cell: (r) => format.number(r.seats) },
          { key: 'guests', header: t('col.covers'), align: 'end', cell: (r) => format.number(r.guests) },
          { key: 'net', header: t('col.net'), align: 'end', cell: (r) => format.amount(r.netFils) },
          {
            key: 'per',
            header: t('seats.per_seat'),
            align: 'end',
            cell: (r) => format.amount(r.perSeatDayFils),
          },
        ]}
      />
      {data.areas.length > 1 && (
        <Table
          caption={t('seats.by_area')}
          rows={data.areas}
          rowKey={(r) => r.id}
          columns={[
            { key: 'area', header: t('seats.area'), cell: (r) => <bdi>{localName(r)}</bdi> },
            { key: 'seats', header: t('seats.seats'), align: 'end', cell: (r) => format.number(r.seats) },
            {
              key: 'per',
              header: t('seats.per_seat'),
              align: 'end',
              cell: (r) => format.amount(r.perSeatDayFils),
            },
          ]}
        />
      )}
      {data.slots.length > 0 && (
        <Table
          caption={t('seats.by_hour')}
          rows={data.slots}
          rowKey={(r) => `${r.weekday}-${r.hour}`}
          columns={[
            { key: 'day', header: t('seats.weekday'), cell: (r) => weekday(r.weekday) },
            { key: 'hour', header: t('filter.hour'), cell: (r) => <bdi dir="ltr">{r.hour}:00</bdi> },
            {
              key: 'per',
              header: t('seats.per_seat_hour'),
              align: 'end',
              cell: (r) => format.amount(r.perSeatFils),
            },
          ]}
        />
      )}
      {data.unknownTableFils !== 0 && (
        <p className="text-sm text-ink-soft">
          {t('seats.unknown', { amount: format.money(data.unknownTableFils) })}
        </p>
      )}
    </div>
  )
}
