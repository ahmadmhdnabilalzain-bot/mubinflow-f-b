import { nightlifeApi, type VipTable } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { NightHeader } from '@/features/nightlife/night-header.tsx'
import { TableBottles } from '@/features/nightlife/packages.tsx'
import { ReasonDialog } from '@/features/nightlife/reason-dialog'
import { SpendBar } from '@/features/nightlife/spend-bar.tsx'
import { useSelectedTable, VipPlan } from '@/features/nightlife/vip-plan.tsx'
import { WristbandButton } from '@/features/nightlife/wristband-button.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  LinkButton,
  MoneyField,
  QueryView,
  ScreenBody,
  SelectField,
  Tabs,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [nightlifeApi.vipBoard]

export default function VipPage() {
  const t = useT('nightlife')
  const localName = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const board = useApi(nightlifeApi.vipBoard, { query: {}, live: ['nightlife', 'ordering'] })
  return (
    <div className="flex h-full flex-col">
      <NightHeader title={t('vip.title')} />
      <ScreenBody className="p-3 sm:p-4">
        <QueryView query={board}>
          {(data) => {
            if (!data.event) {
              return (
                <EmptyState
                  title={t('no_night')}
                  body={t('no_night_hint')}
                  {...(can('nightlife.manage')
                    ? { action: <LinkButton to="/nights">{t('plan_night')}</LinkButton> }
                    : {})}
                />
              )
            }
            const event = data.event
            return (
              <>
                <h2 className="mb-3 font-semibold">
                  {localName(event)} · {format.date(event.date)}
                </h2>
                {data.tables.length === 0 ? (
                  <EmptyState title={t('vip.empty')} body={t('vip.empty_hint')} />
                ) : (
                  <Views eventId={event.id} tables={data.tables} />
                )}
              </>
            )
          }}
        </QueryView>
      </ScreenBody>
    </div>
  )
}

function Views({ eventId, tables }: { eventId: string; tables: VipTable[] }) {
  const t = useT('nightlife')
  const [view, setView] = useState('plan')
  const { selected, select } = useSelectedTable(tables)
  const card = (table: VipTable) => (
    <div data-vip={table.name}>
      <TableCard eventId={eventId} table={table} />
    </div>
  )
  return (
    <Tabs
      value={view}
      onChange={setView}
      tabs={[
        {
          key: 'plan',
          label: t('vip.plan'),
          content: (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
              <VipPlan tables={tables} selectedId={selected?.tableId ?? null} onSelect={select} />
              <div aria-live="polite">
                {selected ? card(selected) : <p className="text-ink-soft">{t('vip.choose')}</p>}
              </div>
            </div>
          ),
        },
        {
          key: 'list',
          label: t('vip.list'),
          content: (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
              {tables.map((table) => (
                <li key={table.tableId}>{card(table)}</li>
              ))}
            </ul>
          ),
        },
      ]}
    />
  )
}

function TableCard({ eventId, table }: { eventId: string; table: VipTable }) {
  const t = useT('nightlife')
  const format = useFormat()
  const navigate = useNavigate()
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const [booking, setBooking] = useState(false)
  const [asking, setAsking] = useState(false)
  const [letting, setLetting] = useState(false)
  const [taking, setTaking] = useState(false)
  const { can } = useSession()
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const seat = useAction(nightlifeApi.seatBooking, {
    refreshes: REFRESH,
    onDone: (r) => navigate(`/pos/order/${r.orderId}`),
  })
  const cancel = useAction(nightlifeApi.cancelBooking, { refreshes: REFRESH })
  const short = useAction(nightlifeApi.shortfall, { refreshes: REFRESH })
  const b = table.booking
  const minimum = table.perPerson
    ? t('vip.per_person', { amount: format.money(table.minSpendFils) })
    : t('vip.minimum', { amount: format.money(table.minSpendFils) })
  return (
    <div className="grid gap-2 rounded-card border border-line bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">{table.name}</h3>
        {b?.shortfall === 'charged' && <Badge tone="good">{t('vip.charged')}</Badge>}
        {b?.shortfall === 'waived' && <Badge>{t('vip.waived')}</Badge>}
        {b?.status === 'closed' && <Badge>{t('vip.closed')}</Badge>}
        {!b && <Badge tone="good">{t('vip.free')}</Badge>}
      </div>
      <p className="text-sm text-ink-soft">{minimum}</p>
      {b && (
        <>
          <p className="font-medium">
            {b.name} · <span className="num">{b.covers}</span>
            {b.promoter ? ` · ${b.promoter}` : ''}
          </p>
          {b.depositFils > 0 && (
            <p className="text-sm">
              {b.depositLeftFils > 0
                ? t('vip.deposit_held', { amount: format.money(b.depositLeftFils) })
                : t('vip.deposit_used', { amount: format.money(b.depositFils) })}
            </p>
          )}
          {b.status !== 'booked' && <SpendBar spent={b.spentFils} minimum={b.minSpendFils} />}
        </>
      )}
      {b?.status === 'seated' && b.orderId && <TableBottles orderId={b.orderId} guestName={b.name} />}
      <div className="flex flex-wrap gap-2">
        {!b && (
          <Button size="lg" onClick={() => setBooking(true)}>
            {t('vip.book')}
          </Button>
        )}
        {b && b.status !== 'closed' && b.depositFils === 0 && can('payments.take') && (
          <Button size="lg" variant="secondary" onClick={() => setTaking(true)}>
            {t('vip.deposit_take')}
          </Button>
        )}
        {b?.status === 'booked' && (
          <>
            <Button
              size="lg"
              busy={seat.isPending}
              onClick={() => seat.mutate({ params: { id: b.id } }, failed)}
            >
              {t('vip.seat')}
            </Button>
            <Button
              size="lg"
              variant="secondary"
              onClick={() => cancel.mutate({ params: { id: b.id } }, failed)}
            >
              {t('vip.cancel')}
            </Button>
          </>
        )}
        {b?.status === 'seated' && b.orderId && (
          <>
            <WristbandButton orderId={b.orderId} />
            <LinkButton size="lg" variant="secondary" to={`/pos/order/${b.orderId}`}>
              {t('vip.order')}
            </LinkButton>
            {b.remainingFils > 0 && b.shortfall === 'none' && (
              <>
                <Button size="lg" onClick={() => setAsking(true)}>
                  {t('vip.charge')}
                </Button>
                <Button size="lg" variant="secondary" onClick={() => setLetting(true)}>
                  {t('vip.waive')}
                </Button>
              </>
            )}
          </>
        )}
      </div>
      {letting && b && (
        <ReasonDialog
          title={t('minimum.let_go')}
          confirm={t('minimum.confirm')}
          busy={short.isPending}
          onClose={() => setLetting(false)}
          onConfirm={(reason) =>
            short.mutate(
              { params: { id: b.id }, body: { action: 'waive', reason } },
              { ...failed, onSuccess: () => setLetting(false) },
            )
          }
        />
      )}
      {asking && b && (
        <Dialog
          open
          size="sm"
          onClose={() => setAsking(false)}
          title={t('vip.charge_ask', { amount: format.money(b.remainingFils) })}
          footer={
            <Button
              size="lg"
              busy={short.isPending}
              onClick={() =>
                short.mutate(
                  { params: { id: b.id }, body: { action: 'charge' } },
                  { ...failed, onSettled: () => setAsking(false) },
                )
              }
            >
              {t('vip.charge_add')}
            </Button>
          }
        >
          <p>{t('vip.charge_note')}</p>
        </Dialog>
      )}
      {taking && b && <TakeDeposit bookingId={b.id} onClose={() => setTaking(false)} />}
      {booking && <Book eventId={eventId} tableId={table.tableId} onClose={() => setBooking(false)} />}
    </div>
  )
}

function TakeDeposit({ bookingId, onClose }: { bookingId: string; onClose: () => void }) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  // One number for one dialog, so that a second tap takes nothing more.
  const [paymentId] = useState(newId)
  const [amount, setAmount] = useState<number | null>(null)
  const [method, setMethod] = useState<'cash' | 'card' | 'bank_transfer'>('card')
  const take = useAction(nightlifeApi.bookingDeposit, { refreshes: REFRESH, onDone: onClose })
  return (
    <Dialog
      open
      size="sm"
      onClose={onClose}
      title={t('vip.deposit_take')}
      footer={
        <Button
          size="lg"
          busy={take.isPending}
          disabled={!amount || amount < 100}
          onClick={() =>
            take.mutate(
              { params: { id: bookingId }, body: { paymentId, method, amountFils: amount as number } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('vip.deposit_take')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <MoneyField label={t('vip.deposit_amount')} value={amount} onChange={setAmount} />
        <SelectField
          label={t('shisha.paid_by')}
          value={method}
          onChange={(e) => setMethod(e.target.value as 'cash' | 'card' | 'bank_transfer')}
          options={[
            { value: 'card', label: t('shisha.card') },
            { value: 'cash', label: t('shisha.cash') },
            { value: 'bank_transfer', label: t('vip.transfer') },
          ]}
        />
      </div>
    </Dialog>
  )
}

function Book({ eventId, tableId, onClose }: { eventId: string; tableId: string; onClose: () => void }) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const promoters = useApi(nightlifeApi.promoters)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [covers, setCovers] = useState('4')
  const [promoterId, setPromoterId] = useState('')
  const book = useAction(nightlifeApi.bookTable, { refreshes: REFRESH, once: true, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('vip.book')}
      footer={
        <Button
          size="lg"
          busy={book.isPending}
          disabled={!name.trim() || !Number(covers)}
          onClick={() =>
            book.mutate(
              {
                body: {
                  eventId,
                  tableId,
                  name,
                  phone,
                  covers: Number(covers),
                  promoterId: promoterId || null,
                },
              },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('vip.book')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField label={t('entry.name')} value={name} autoFocus onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('entry.phone')}
          value={phone}
          dir="ltr"
          onChange={(e) => setPhone(e.target.value)}
        />
        <TextField
          label={t('vip.covers')}
          value={covers}
          dir="ltr"
          inputMode="numeric"
          onChange={(e) => setCovers(e.target.value.replace(/\D/g, ''))}
        />
        <SelectField
          label={t('entry.promoter')}
          value={promoterId}
          onChange={(e) => setPromoterId(e.target.value)}
          options={[
            { value: '', label: t('entry.nobody') },
            ...(promoters.data ?? []).filter((p) => p.active).map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
      </div>
    </Dialog>
  )
}
