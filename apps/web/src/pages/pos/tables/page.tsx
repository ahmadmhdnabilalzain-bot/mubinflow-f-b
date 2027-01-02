import {
  type Channel,
  type FloorTable,
  floorApi,
  type Handover,
  type OrderSummary,
  orderingApi,
} from '@mubinflow/contracts'
import { Bell, CircleHelp, Clock, Flame, Hourglass, UserRound } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useMyTables } from '@/entities/floor'
import { minutesSince, useDueText, useNow } from '@/entities/order'
import { Arrivals } from '@/features/ordering/arrivals.tsx'
import { Chip } from '@/features/ordering/choice-chip.tsx'
import { GuestDesk } from '@/features/ordering/guest-desk.tsx'
import { RunnerIftarBar } from '@/features/ordering/iftar.tsx'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { usePractising } from '@/features/ordering/practice-banner.tsx'
import { UnsentNote } from '@/features/ordering/unsent.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import {
  Button,
  Dialog,
  EmptyState,
  QueryView,
  ScreenBody,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const LOOKS: Record<OrderSummary['state'], string> = {
  seated: 'border-info bg-info-soft',
  ordered: 'border-brand bg-brand-soft',
  food_ready: 'border-good bg-good-soft',
  served: 'border-brand bg-surface',
  bill_asked: 'border-warn bg-warn-soft',
}

export default function TablesPage() {
  const t = useT('ordering')
  const localName = useLocalName()
  const navigate = useNavigate()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const tables = useApi(floorApi.listTables)
  const board = useApi(orderingApi.board, { live: ['ordering', 'payments'] })
  const practising = usePractising()
  const [details, setDetails] = useState<{ channel: Channel; handover?: Handover } | null>(null)
  const rules = useApi(orderingApi.settings)
  const open = useAction(orderingApi.openOrder, {
    refreshes: [orderingApi.board],
    onDone: (order) => navigate(`/pos/order/${order.id}`),
  })
  const start = (channel: Channel, tableIds: string[] = []) =>
    open.mutate({ body: { channel, tableIds } }, { onError: (e) => toast('error', errorText(e)) })

  const clear = useAction(orderingApi.tableCleared, { refreshes: [orderingApi.board] })
  const toClear = new Set(board.data?.toClear ?? [])
  const mine = useMyTables()
  const [onlyMine, setOnlyMine] = useState(false)
  const orders = board.data?.orders ?? []
  const byTable = new Map(orders.flatMap((o) => o.tableIds.map((id) => [id, o] as const)))
  const rest = orders.filter((o) => o.tableIds.length === 0)
  const shown = (tables.data ?? []).filter((table) => !onlyMine || mine.has(table.id))
  const areas = Map.groupBy(shown, (table) => table.areaId)

  return (
    <div className="flex h-full flex-col">
      <PosHeader title={t('nav.tables')} />
      <RunnerIftarBar />
      <Arrivals
        items={
          board.data && tables.data
            ? orders
                .filter((o) => o.state === 'food_ready')
                .map((o) => ({
                  id: o.id,
                  name:
                    tables.data
                      .filter((x) => o.tableIds.includes(x.id))
                      .map((x) => x.name)
                      .join(' + ') || `#${o.number}`,
                }))
            : undefined
        }
        say={(names) => t('arrivals.ready', { names })}
      />
      <ScreenBody className="p-3 sm:p-4">
        <GuestDesk />
        <div className="mb-4 flex flex-wrap gap-2">
          <Button size="lg" onClick={() => start('takeaway')}>
            {t('new.takeaway')}
          </Button>
          <Button size="lg" variant="secondary" onClick={() => start('counter')}>
            {t('new.counter')}
          </Button>
          <Button size="lg" variant="secondary" onClick={() => setDetails({ channel: 'own_delivery' })}>
            {t('new.delivery')}
          </Button>
          <Button size="lg" variant="secondary" onClick={() => setDetails({ channel: 'phone' })}>
            {t('new.phone')}
          </Button>
          {(['curbside', 'drive_thru'] as const)
            .filter((h) => (h === 'curbside' ? rules.data?.curbside : rules.data?.driveThru))
            .map((handover) => (
              <Button
                key={handover}
                size="lg"
                variant="secondary"
                onClick={() => setDetails({ channel: 'takeaway', handover })}
              >
                {t(`new.${handover}`)}
              </Button>
            ))}
        </div>

        {rest.length > 0 && (
          <section className="mb-6" aria-labelledby="no-table">
            <h2 id="no-table" className="mb-2 font-semibold">
              {t('tables.without')}
            </h2>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2">
              {rest.map((order) => (
                <li key={order.id}>
                  <Tile
                    name={order.servedTables.length ? order.servedTables.join(' + ') : `#${order.number}`}
                    hint={
                      order.handover
                        ? `${t(`handover.${order.handover}`)}${order.car ? ` · ${order.car}` : ''}`
                        : (order.customerName ?? t(`channel.${order.channel}`))
                    }
                    order={order}
                    onClick={() => navigate(`/pos/order/${order.id}`)}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

        {mine.size > 0 && (
          <div className="mb-3 flex gap-2">
            <Chip on={!onlyMine} onClick={() => setOnlyMine(false)}>
              {t('tables.all')}
            </Chip>
            <Chip on={onlyMine} onClick={() => setOnlyMine(true)}>
              {t('tables.mine')}
            </Chip>
          </div>
        )}
        <QueryView query={tables}>
          {(all) =>
            all.length === 0 ? (
              <EmptyState title={t('tables.empty')} body={t('tables.empty_hint')} />
            ) : (
              [...areas.values()].map((list) => {
                const first = list[0] as FloorTable
                return (
                  <section key={first.areaId} className="mb-6" aria-labelledby={`area-${first.areaId}`}>
                    <h2 id={`area-${first.areaId}`} className="mb-2 font-semibold">
                      {localName({ name: first.areaName, nameAr: first.areaNameAr })}
                    </h2>
                    <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2">
                      {list.map((table) => {
                        const order = byTable.get(table.id)
                        return (
                          <li key={table.id} className="grid gap-1">
                            <Tile
                              name={table.name}
                              hint={t('tables.seats', { count: table.seats })}
                              order={order}
                              // Opening the table again settles a practice order left on it, or says why not.
                              onClick={() =>
                                order && order.practice === practising
                                  ? navigate(`/pos/order/${order.id}`)
                                  : start('waiter', [table.id])
                              }
                              toClear={!order && toClear.has(table.id)}
                            />
                            {!order && toClear.has(table.id) && (
                              <Button
                                size="lg"
                                variant="secondary"
                                aria-label={t('tables.cleared_table', { name: table.name })}
                                onClick={() => clear.mutate({ params: { id: table.id } })}
                              >
                                {t('tables.cleared')}
                              </Button>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                )
              })
            )
          }
        </QueryView>
      </ScreenBody>
      {details && <CustomerDialog {...details} onClose={() => setDetails(null)} />}
    </div>
  )
}

function Tile({
  name,
  hint,
  order,
  onClick,
  toClear = false,
}: {
  name: string
  hint: string
  toClear?: boolean
  order: OrderSummary | undefined
  onClick: () => void
}) {
  const t = useT('ordering')
  const format = useFormat()
  const dueText = useDueText()
  const now = useNow(30_000)
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'flex min-h-28 w-full flex-col items-start gap-1 rounded-card border-2 p-3 text-start',
        order ? LOOKS[order.state] : 'border-line bg-surface hover:bg-sunken',
        toClear && 'border-dashed border-warn',
        order?.late && 'border-danger',
      )}
    >
      <span className="flex w-full items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold">{name}</span>
        {order?.covers ? (
          <span className="flex items-center gap-1 text-sm num">
            <UserRound className="size-4" aria-hidden />
            {order.covers}
          </span>
        ) : null}
      </span>
      {order ? (
        <>
          {order.practice && <span className="font-bold text-warn">{t('practice.tag')}</span>}
          <span className="font-medium">{t(`state.${order.state}`)}</span>
          <span className="flex w-full items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-1">
              <Clock className="size-4" aria-hidden />
              {t('minutes', { count: minutesSince(order.lastVisitAt, now) })}
            </span>
            <span className="num">{format.amount(order.totalFils)}</span>
          </span>
          {order.payBy && (
            <span className="flex items-center gap-1 text-sm font-semibold">
              <Hourglass className="size-4" aria-hidden />
              {t('tables.awaiting_payment')}
            </span>
          )}
          {order.dueAt && <span className="text-sm font-semibold">{dueText(order.dueAt)}</span>}
          <UnsentNote unsent={order.unsent} className="flex items-center gap-1 text-sm font-semibold" />
          {order.guestNewsAt && order.pending === 0 && (
            <span className="flex items-center gap-1 text-sm font-semibold">
              <Bell className="size-4" aria-hidden />
              {t('tables.guest_news')}
            </span>
          )}
          {order.leaveBy && (
            <span className="text-sm">{t('tables.leave_by', { time: format.time(order.leaveBy) })}</span>
          )}
          {order.carHereAt && <span className="text-sm font-bold">{t('handover.here_badge')}</span>}
          {order.pending > 0 && (
            <span className="flex items-center gap-1 text-sm font-semibold">
              <Bell className="size-4" aria-hidden />
              {t('tables.guest_ordered')}
            </span>
          )}
          {order.paymentUnsure && (
            <span className="flex items-center gap-1 text-sm font-semibold text-warn">
              <CircleHelp className="size-4" aria-hidden />
              {t('tables.payment_unsure')}
            </span>
          )}
          {order.waiting && (
            <span className="flex items-center gap-1 text-sm font-semibold">
              <Hourglass className="size-4" aria-hidden />
              {t(`tables.waiting_${order.waiting}`)}
            </span>
          )}
          {(order.late || order.overTime) && (
            <span className="flex items-center gap-1 text-sm font-semibold">
              <Flame className="size-4" aria-hidden />
              {t(order.late ? 'tables.late' : 'tables.over_time')}
            </span>
          )}
        </>
      ) : (
        <>
          <span className={cx('font-medium', toClear ? 'text-warn' : 'text-ink-soft')}>
            {t(toClear ? 'tables.to_clear' : 'state.free')}
          </span>
          <span className="text-sm text-ink-soft">{hint}</span>
        </>
      )}
      {order && order.tableIds.length === 0 && <span className="text-sm">{hint}</span>}
    </button>
  )
}

/** An order for somebody who is not at a table needs to know who it is for, or which car. */
function CustomerDialog({
  channel,
  handover,
  onClose,
}: {
  channel: Channel
  handover?: Handover | undefined
  onClose: () => void
}) {
  const t = useT('ordering')
  const navigate = useNavigate()
  const errorText = useErrorText('ordering')
  const [form, setForm] = useState({ customerName: '', phone: '', address: '', time: '', car: '' })
  const open = useAction(orderingApi.openOrder, {
    refreshes: [orderingApi.board],
    // A second press before the button greys out must not start a second order.
    once: true,
    onDone: (order) => navigate(`/pos/order/${order.id}`),
  })
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value })
  const submit = () => {
    const due = form.time ? new Date(form.time) : null
    open.mutate({
      body: {
        channel,
        customerName: form.customerName || null,
        phone: form.phone || null,
        address: form.address || null,
        dueAt: due ? due.toISOString() : null,
        ...(handover ? { handover, car: form.car || null } : {}),
      },
    })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(`new.${handover ?? (channel === 'own_delivery' ? 'delivery' : 'phone')}`)}
      footer={
        <Button
          size="lg"
          busy={open.isPending}
          disabled={!form.customerName && !form.phone && !form.car}
          onClick={submit}
        >
          {t('new.start')}
        </Button>
      }
    >
      <div className="grid gap-4">
        {open.error && (
          <p role="alert" className="text-danger">
            {errorText(open.error)}
          </p>
        )}
        {handover && <TextField label={t('customer.car')} value={form.car} onChange={set('car')} />}
        <TextField label={t('customer.name')} value={form.customerName} onChange={set('customerName')} />
        <TextField
          label={t('customer.phone')}
          type="tel"
          dir="ltr"
          value={form.phone}
          onChange={set('phone')}
        />
        {channel === 'own_delivery' && (
          <TextArea label={t('customer.address')} value={form.address} onChange={set('address')} />
        )}
        <TextField
          label={t('customer.due')}
          hint={t('customer.due_hint')}
          type="datetime-local"
          value={form.time}
          onChange={set('time')}
        />
      </div>
    </Dialog>
  )
}
