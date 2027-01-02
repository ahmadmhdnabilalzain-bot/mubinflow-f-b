import {
  floorApi,
  type ListEntry,
  type NightEvent,
  type NightReport,
  nightlifeApi,
  type Permit,
} from '@mubinflow/contracts'
import { useState } from 'react'
import { useParams } from 'react-router'
import { useSession } from '@/entities/session'
import { EntryForm } from '@/features/nightlife/entry-form.tsx'
import { EventForm } from '@/features/nightlife/event-form.tsx'
import { Performers } from '@/features/nightlife/performers.tsx'
import { type ReportRow, reportRows } from '@/features/nightlife/report-rows.ts'
import { TicketSaleCard } from '@/features/nightlife/ticket-sale.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  ConfirmDialog,
  EmptyState,
  ExportButton,
  LinkButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  Stat,
  Table,
  Tabs,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function NightPage() {
  const { id = '' } = useParams()
  const t = useT('nightlife')
  const localName = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const detail = useApi(nightlifeApi.event, { params: { id }, live: ['nightlife'] })
  const [tab, setTab] = useState('details')
  return (
    <QueryView query={detail}>
      {(data) => {
        const { event, permits } = data
        return (
          <>
            <PageHeader
              title={localName(event)}
              intro={`${format.date(event.date)} · ${event.doorsAt}`}
              actions={<Actions event={event} />}
            />
            {data.permitNumber && (
              <p className="mb-3 font-medium">{t('events.permit_number', { number: data.permitNumber })}</p>
            )}
            <Permits permits={permits} />
            {(data.performersNeeded || data.performers.length > 0 || event.entertainment) &&
              event.status !== 'cancelled' && <Performers detail={data} manage={can('nightlife.manage')} />}
            <Tabs
              value={tab}
              onChange={setTab}
              tabs={[
                {
                  key: 'details',
                  label: t('events.tab.details'),
                  content: (
                    <>
                      <Details event={event} />
                      {event.ticketed && event.status !== 'cancelled' && can('nightlife.manage') && (
                        <TicketSaleCard event={event} />
                      )}
                    </>
                  ),
                },
                { key: 'list', label: t('events.tab.list'), content: <GuestList event={event} /> },
                { key: 'tables', label: t('events.tab.tables'), content: <TablePrices event={event} /> },
                ...(can('nightlife.reports')
                  ? [{ key: 'report', label: t('events.tab.report'), content: <Report event={event} /> }]
                  : []),
              ]}
            />
          </>
        )
      }}
    </QueryView>
  )
}

const REFRESH = [nightlifeApi.event, nightlifeApi.events]

function Actions({ event }: { event: NightEvent }) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const [calling, setCalling] = useState(false)
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const publish = useAction(nightlifeApi.publishEvent, { refreshes: REFRESH })
  const cancel = useAction(nightlifeApi.cancelEvent, { refreshes: REFRESH, onDone: () => setCalling(false) })
  return (
    <>
      <Badge
        tone={event.status === 'published' ? 'good' : event.status === 'cancelled' ? 'danger' : 'neutral'}
      >
        {t(`events.${event.status}`)}
      </Badge>
      {event.status === 'draft' && (
        <Button busy={publish.isPending} onClick={() => publish.mutate({ params: { id: event.id } }, failed)}>
          {t('events.publish')}
        </Button>
      )}
      {event.status !== 'cancelled' && (
        <Button variant="secondary" onClick={() => setCalling(true)}>
          {t('events.cancel')}
        </Button>
      )}
      <ConfirmDialog
        open={calling}
        onClose={() => setCalling(false)}
        title={t('events.cancel')}
        body={t('events.cancel_body')}
        action={t('events.cancel')}
        busy={cancel.isPending}
        onConfirm={() => cancel.mutate({ params: { id: event.id } }, failed)}
      />
    </>
  )
}

function Permits({ permits }: { permits: Permit[] }) {
  const t = useT('nightlife')
  const format = useFormat()
  const localName = useLocalName()
  if (permits.length === 0) return null
  const missing = permits.some((p) => !p.ready)
  return (
    <Card title={t('events.permits')} className="mb-5">
      <ul className="grid gap-2">
        {permits.map((p) => (
          <li key={p.title.en} className="flex flex-wrap items-center justify-between gap-2">
            <span>{localName({ name: p.title.en, nameAr: p.title.ar })}</span>
            {p.ready ? (
              <Badge tone="good">{t('events.permit_ready')}</Badge>
            ) : p.blocks ? (
              <Badge tone="warn">{t('events.permit_missing', { date: format.date(p.applyBy) })}</Badge>
            ) : (
              <Badge>{t('events.permit_warn')}</Badge>
            )}
          </li>
        ))}
      </ul>
      {missing && (
        <div className="mt-3">
          <LinkButton variant="secondary" to="/compliance">
            {t('events.add_papers')}
          </LinkButton>
        </div>
      )}
    </Card>
  )
}

function Details({ event }: { event: NightEvent }) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const save = useAction(nightlifeApi.updateEvent, {
    refreshes: REFRESH,
    onDone: () => toast('done', t('events.saved')),
  })
  if (event.status === 'cancelled') return null
  return (
    <EventForm
      key={`${event.id}:${event.status}`}
      start={event}
      today={event.date}
      busy={save.isPending}
      onSave={(body) =>
        save.mutate({ params: { id: event.id }, body }, { onError: (e) => toast('error', errorText(e)) })
      }
    />
  )
}

function GuestList({ event }: { event: NightEvent }) {
  const t = useT('nightlife')
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const entries = useApi(nightlifeApi.entries, { params: { id: event.id }, live: ['nightlife'] })
  const [adding, setAdding] = useState(false)
  const remove = useAction(nightlifeApi.cancelEntry, {
    refreshes: [nightlifeApi.entries],
    onDone: () => toast('done', t('entry.removed')),
  })
  return (
    <>
      <QueryView query={entries}>
        {(all) => {
          const listed = all.filter((e) => e.status === 'listed')
          return (
            <div className="grid gap-3">
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setAdding(true)}>{t('door.add_guest')}</Button>
                <ExportButton<ListEntry>
                  fileName={`guest-list-${event.date}`}
                  rows={listed}
                  columns={[
                    { header: t('entry.name'), value: (e) => e.name },
                    { header: t('entry.phone'), value: (e) => e.phone ?? '' },
                    { header: t('entry.plus'), value: (e) => e.plusOnes },
                    { header: t('entry.promoter'), value: (e) => e.promoter ?? '' },
                  ]}
                />
                <PrintButton />
              </div>
              {listed.length === 0 ? (
                <EmptyState title={t('door.list_empty')} />
              ) : (
                <Table
                  caption={t('events.tab.list')}
                  rows={listed}
                  rowKey={(e) => e.id}
                  columns={[
                    { key: 'name', header: t('entry.name'), cell: (e) => e.name },
                    {
                      key: 'places',
                      header: t('events.listed'),
                      cell: (e) => t('door.arrived', { arrived: e.arrived, places: 1 + e.plusOnes }),
                    },
                    {
                      key: 'who',
                      header: t('entry.promoter'),
                      cell: (e) => e.promoter ?? '',
                      optional: true,
                    },
                    {
                      key: 'out',
                      header: t('entry.remove'),
                      align: 'end',
                      cell: (e) => (
                        <Button
                          variant="quiet"
                          size="sm"
                          onClick={() =>
                            remove.mutate(
                              { params: { id: e.id } },
                              { onError: (x) => toast('error', errorText(x)) },
                            )
                          }
                        >
                          {t('entry.remove')}
                        </Button>
                      ),
                    },
                  ]}
                />
              )}
            </div>
          )
        }}
      </QueryView>
      {adding && <EntryForm event={event} onClose={() => setAdding(false)} />}
    </>
  )
}

function TablePrices({ event }: { event: NightEvent }) {
  const t = useT('nightlife')
  const tables = useApi(floorApi.listTables)
  const board = useApi(nightlifeApi.vipBoard, { query: { eventId: event.id } })
  return (
    <QueryView query={tables}>
      {(all) => (
        <QueryView query={board}>
          {(current) =>
            all.length === 0 ? (
              <EmptyState
                title={t('vip.empty')}
                action={<LinkButton to="/floor">{t('nav.vip')}</LinkButton>}
              />
            ) : (
              <PriceForm eventId={event.id} tables={all} current={current.tables} />
            )
          }
        </QueryView>
      )}
    </QueryView>
  )
}

interface Price {
  on: boolean
  minSpendFils: number | null
  perPerson: boolean
}

function PriceForm({
  eventId,
  tables,
  current,
}: {
  eventId: string
  tables: { id: string; name: string }[]
  current: { tableId: string; minSpendFils: number; perPerson: boolean }[]
}) {
  const t = useT('nightlife')
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const [prices, setPrices] = useState<Record<string, Price>>(() =>
    Object.fromEntries(
      tables.map((table) => {
        const known = current.find((c) => c.tableId === table.id)
        return [
          table.id,
          {
            on: Boolean(known),
            minSpendFils: known?.minSpendFils ?? null,
            perPerson: known?.perPerson ?? false,
          },
        ]
      }),
    ),
  )
  const set = (id: string, change: Partial<Price>) =>
    setPrices((all) => ({ ...all, [id]: { ...(all[id] as Price), ...change } }))
  const save = useAction(nightlifeApi.saveTablePrices, {
    refreshes: [nightlifeApi.vipBoard],
    onDone: () => toast('done', t('events.saved')),
  })
  return (
    <div className="grid gap-3">
      <p className="text-ink-soft">{t('events.tables_help')}</p>
      <ul className="grid gap-2 md:grid-cols-2">
        {tables.map((table) => {
          const price = prices[table.id] as Price
          return (
            <li key={table.id} className="grid gap-2 rounded-card border border-line bg-surface p-3">
              <CheckboxField label={table.name} checked={price.on} onChange={(on) => set(table.id, { on })} />
              {price.on && (
                <>
                  <MoneyField
                    label={t('events.min_spend')}
                    value={price.minSpendFils}
                    onChange={(minSpendFils) => set(table.id, { minSpendFils })}
                  />
                  <CheckboxField
                    label={t('events.each_person')}
                    checked={price.perPerson}
                    onChange={(perPerson) => set(table.id, { perPerson })}
                  />
                </>
              )}
            </li>
          )
        })}
      </ul>
      <div>
        <Button
          busy={save.isPending}
          onClick={() =>
            save.mutate(
              {
                params: { id: eventId },
                body: {
                  prices: tables
                    .filter((table) => prices[table.id]?.on && prices[table.id]?.minSpendFils !== null)
                    .map((table) => ({
                      tableId: table.id,
                      minSpendFils: prices[table.id]?.minSpendFils ?? 0,
                      perPerson: prices[table.id]?.perPerson ?? false,
                    })),
                },
              },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('events.save_tables')}
        </Button>
      </div>
    </div>
  )
}

function Report({ event }: { event: NightEvent }) {
  const report = useApi(nightlifeApi.report, { params: { id: event.id }, live: ['nightlife'] })
  return <QueryView query={report}>{(data) => <Figures report={data} />}</QueryView>
}

function Figures({ report }: { report: NightReport }) {
  const localName = useLocalName()
  const t = useT('nightlife')
  const format = useFormat()
  const money = format.money
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        <ExportButton<ReportRow>
          fileName={`night-${report.event.date}`}
          rows={reportRows(report, t)}
          columns={[
            { header: t('report.who'), value: (r) => r.label },
            { header: t('report.guests'), kind: 'number', value: (r) => r.guests },
            { header: t('report.spend'), value: (r) => (r.spendFils === undefined ? '' : r.spendFils / 100) },
            { header: t('report.earned'), value: (r) => r.fils / 100 },
          ]}
        />
        <PrintButton />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('report.profit')} value={money(report.profitFils)} note={t('report.profit_note')} />
        <Stat label={t('report.takings')} value={money(report.takingsFils)} note={t('report.takings_note')} />
        <Stat label={t('report.admitted')} value={report.admitted} />
        <Stat label={t('report.refused')} value={report.refused} />
        <Stat label={t('report.cover')} value={money(report.coverFils)} />
        {report.unpaidCoverFils > 0 && (
          <Stat
            label={t('report.unpaid_cover')}
            value={money(report.unpaidCoverFils)}
            note={t('report.unpaid_people', { count: report.unpaidCoverPeople })}
          />
        )}
        <Stat label={t('report.fee')} value={money(report.feeFils)} />
        <Stat label={t('report.promo')} value={money(report.promoFils)} />
        <Stat label={t('report.commission')} value={money(report.commissionFils)} />
        <Stat label={t('report.comps')} value={money(report.compFils)} />
        <Stat
          label={t('report.walkouts')}
          value={money(report.walkoutFils)}
          {...(report.walkoutFils > 0 ? { tone: 'danger' as const } : {})}
        />
      </div>
      {report.bottles.sold + report.bottles.missing.length > 0 && (
        <p className="font-medium">
          {t('report.bottles', { sold: report.bottles.sold, delivered: report.bottles.delivered })}
        </p>
      )}
      {report.bottles.missing.length > 0 && (
        <Table
          caption={t('report.bottles_missing')}
          rows={report.bottles.missing.map((m, i) => ({ ...m, key: String(i) }))}
          rowKey={(m) => m.key}
          columns={[
            {
              key: 'item',
              header: t('report.bottle'),
              cell: (m) => localName({ name: m.item, nameAr: m.itemAr }),
            },
            { key: 'where', header: t('report.bottle_for'), cell: (m) => m.where },
            {
              key: 'state',
              header: t('report.bottle_state'),
              cell: (m) => t(m.offBill ? 'runs.off_bill' : `runs.state.${m.state}`),
            },
            { key: 'by', header: t('report.bottle_by'), cell: (m) => m.takenBy ?? '' },
          ]}
        />
      )}
      {report.openTabs.length > 0 && (
        <Table
          caption={t('report.open_tabs')}
          rows={report.openTabs}
          rowKey={(x) => x.name}
          columns={[
            { key: 'name', header: t('report.open_tab'), cell: (x) => x.name },
            { key: 'owed', header: t('report.open_owed'), align: 'end', cell: (x) => money(x.openFils) },
            { key: 'held', header: t('report.open_held'), align: 'end', cell: (x) => money(x.holdFils) },
            { key: 'why', header: t('minimum.reason'), cell: (x) => x.keptReason ?? '' },
          ]}
        />
      )}
      {report.promoters.length > 0 && (
        <Table
          caption={t('promoters.title')}
          rows={report.promoters}
          rowKey={(p) => p.name}
          columns={[
            { key: 'name', header: t('report.who'), cell: (p) => p.name },
            { key: 'listed', header: t('report.listed'), cell: (p) => p.listed, align: 'end' },
            { key: 'guests', header: t('report.guests'), cell: (p) => p.guests, align: 'end' },
            { key: 'spend', header: t('report.spend'), cell: (p) => money(p.spendFils), align: 'end' },
            { key: 'earned', header: t('report.earned'), cell: (p) => money(p.commissionFils), align: 'end' },
          ]}
        />
      )}
    </div>
  )
}
