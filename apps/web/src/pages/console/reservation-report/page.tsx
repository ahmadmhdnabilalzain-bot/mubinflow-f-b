import { orderingApi, type Reservation, type ReservationReport, reservationsApi } from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { clock, shownName } from '@/features/reservations/common'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  Stat,
  Table,
  TextField,
} from '@/shared/ui'

export default function ReservationReportPage() {
  const t = useT('reservations')
  const { branch } = useSession()
  const today = businessDay(new Date(), branch.closingHour)
  const [from, setFrom] = useState(() => addDays(today, -30))
  const [to, setTo] = useState(today)
  const report = useApi(reservationsApi.report, {
    query: { from, to },
    enabled: from <= to,
    keepPrevious: true,
  })
  const columns = [
    { header: t('date'), value: (r: Reservation) => r.businessDay },
    { header: t('time'), value: (r: Reservation) => clock(r.at) },
    { header: t('name'), value: (r: Reservation) => shownName(r, t('source.walk_in')) },
    { header: t('phone'), value: (r: Reservation) => r.phone },
    { header: t('party'), kind: 'number' as const, value: (r: Reservation) => r.partySize },
    { header: t('source'), value: (r: Reservation) => r.channelName ?? t(`source.${r.source}`) },
    { header: t('state'), value: (r: Reservation) => t(`status.${r.status}`) },
  ]
  return (
    <>
      <PageHeader
        title={t('report.title')}
        intro={t('report.intro')}
        actions={
          <>
            <ExportButton
              fileName={`reservations-${from}-${to}`}
              columns={columns}
              rows={report.data?.reservations ?? []}
            />
            <PrintButton />
          </>
        }
      />
      <div className="mb-5 flex flex-wrap gap-3">
        <TextField
          label={t('report.from')}
          type="date"
          value={from}
          onChange={(e) => e.target.value && setFrom(e.target.value)}
        />
        <TextField
          label={t('report.to')}
          type="date"
          value={to}
          onChange={(e) => e.target.value && setTo(e.target.value)}
        />
      </div>
      <QueryView query={report}>{(data) => <Report data={data} />}</QueryView>
    </>
  )
}

function Report({ data }: { data: ReservationReport }) {
  const t = useT('reservations')
  const format = useFormat()
  const spend = useApi(orderingApi.spendPerGuest).data?.fils ?? null
  // Guests who are still to come, in the days asked for.
  const expected = data.reservations.filter((r) => r.status === 'booked').reduce((n, r) => n + r.partySize, 0)
  if (data.reservations.length === 0)
    return <EmptyState title={t('report.empty')} body={t('report.empty_body')} />
  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label={t('report.bookings')} value={format.number(data.total.bookings)} />
        <Stat label={t('report.covers')} value={format.number(data.total.covers)} />
        <Stat
          label={t('report.no_show_rate')}
          value={format.percent(data.noShowRateBp)}
          note={t('report.no_show_note', { count: data.total.noShows })}
        />
        <Stat label={t('report.cancelled')} value={format.number(data.total.cancelled)} />
        <Stat
          label={t('report.turn')}
          value={data.averageTurnMinutes === null ? '—' : t('minutes', { count: data.averageTurnMinutes })}
        />
      </div>
      {spend !== null && expected > 0 && (
        <Stat
          label={t('report.ahead')}
          value={format.money(expected * spend)}
          note={t('report.ahead_note', { count: expected, each: format.money(spend) })}
        />
      )}
      <Table
        caption={t('report.by_source')}
        rows={data.bySource}
        rowKey={(r) => `${r.source}:${r.channel ?? ''}`}
        columns={[
          { key: 'source', header: t('source'), cell: (r) => r.channel ?? t(`source.${r.source}`) },
          {
            key: 'bookings',
            header: t('report.bookings'),
            align: 'end',
            cell: (r) => format.number(r.bookings),
          },
          { key: 'covers', header: t('report.covers'), align: 'end', cell: (r) => format.number(r.covers) },
          {
            key: 'noShows',
            header: t('report.no_shows'),
            align: 'end',
            cell: (r) => format.number(r.noShows),
          },
          {
            key: 'cancelled',
            header: t('report.cancelled'),
            align: 'end',
            optional: true,
            cell: (r) => format.number(r.cancelled),
          },
        ]}
      />
      <Table
        caption={t('report.list')}
        rows={data.reservations}
        rowKey={(r) => r.id}
        columns={[
          { key: 'date', header: t('date'), cell: (r) => `${format.date(r.businessDay)} ${clock(r.at)}` },
          { key: 'name', header: t('name'), cell: (r) => <bdi>{shownName(r, t('source.walk_in'))}</bdi> },
          { key: 'party', header: t('party'), align: 'end', cell: (r) => format.number(r.partySize) },
          {
            key: 'source',
            header: t('source'),
            optional: true,
            cell: (r) => r.channelName ?? t(`source.${r.source}`),
          },
          { key: 'status', header: t('state'), cell: (r) => t(`status.${r.status}`) },
        ]}
      />
    </div>
  )
}
