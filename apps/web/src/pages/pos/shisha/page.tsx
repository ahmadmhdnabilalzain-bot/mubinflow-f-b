import { nightlifeApi, orderingApi, type ShishaBoard, type ShishaSession } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useNow } from '@/entities/order'
import { useSession } from '@/entities/session'
import { NightHeader } from '@/features/nightlife/night-header.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import {
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  LinkButton,
  MoneyField,
  QueryView,
  ScreenBody,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [nightlifeApi.shishaBoard]

export default function ShishaPage() {
  const t = useT('nightlife')
  const board = useApi(nightlifeApi.shishaBoard, { live: ['nightlife'] })
  return (
    <div className="flex h-full flex-col">
      <NightHeader title={t('shisha.title')} />
      <ScreenBody className="p-3 sm:p-4">
        <QueryView query={board}>{(data) => <Sessions board={data} />}</QueryView>
      </ScreenBody>
    </div>
  )
}

function Sessions({ board }: { board: ShishaBoard }) {
  const t = useT('nightlife')
  const format = useFormat()
  const { can } = useSession()
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  // Coal falls due while nobody touches the screen.
  const now = new Date(useNow()).toISOString()
  const [starting, setStarting] = useState(false)
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const coal = useAction(nightlifeApi.coalDone, { refreshes: REFRESH })
  const end = useAction(nightlifeApi.endShisha, { refreshes: REFRESH })
  return (
    <div className="mx-auto grid max-w-5xl gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-medium">{t('shisha.used', { used: board.seatsUsed, limit: board.seatLimit })}</p>
        <Button
          size="lg"
          disabled={!board.allowed || board.seatLimit === 0}
          onClick={() => setStarting(true)}
        >
          {t('shisha.start')}
        </Button>
      </div>
      {!board.allowed && (
        <p className="text-warn">{board.reason ? t(`errors.serve_${board.reason}`) : t('shisha.closed')}</p>
      )}
      {board.seatLimit === 0 && (
        <EmptyState
          title={t('shisha.no_limit')}
          {...(can('nightlife.manage')
            ? { action: <LinkButton to="/settings/nightlife">{t('nav.settings')}</LinkButton> }
            : {})}
        />
      )}
      {board.sessions.length === 0 ? (
        <p className="text-ink-soft">{t('shisha.empty')}</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3">
          {board.sessions.map((s) => {
            const due = s.nextCoalAt <= now
            const over = s.endsBy <= now
            return (
              <li
                key={s.id}
                data-session={s.label}
                className={cx(
                  'grid gap-2 rounded-card border p-4',
                  due ? 'border-warn bg-warn-soft' : 'border-line bg-surface',
                )}
              >
                <h2 className="text-lg font-semibold">
                  {s.label} · {s.flavour}
                </h2>
                <p className="text-sm">
                  {t('shisha.seats')}: <span className="num">{s.seats}</span> ·{' '}
                  {t('shisha.rounds', { count: s.coalRounds })}
                </p>
                <p className={due ? 'font-semibold' : 'text-ink-soft'} role={due ? 'alert' : undefined}>
                  {due ? t('shisha.coal_due') : t('shisha.coal_in', { time: format.time(s.nextCoalAt) })}
                </p>
                <p className={over ? 'font-medium text-warn' : 'text-sm text-ink-soft'}>
                  {over ? t('shisha.over') : t('shisha.until', { time: format.time(s.endsBy) })}
                </p>
                <Billing session={s} />
                <div className="flex flex-wrap gap-2">
                  <Button size="lg" onClick={() => coal.mutate({ params: { id: s.id } }, failed)}>
                    {t('shisha.coal_done')}
                  </Button>
                  {s.depositFils === 0 ? (
                    <Button
                      size="lg"
                      variant="secondary"
                      onClick={() => end.mutate({ params: { id: s.id }, body: {} }, failed)}
                    >
                      {t('shisha.end')}
                    </Button>
                  ) : (
                    (['return', 'keep'] as const).map((deposit) => (
                      <Button
                        key={deposit}
                        size="lg"
                        variant="secondary"
                        onClick={() => end.mutate({ params: { id: s.id }, body: { deposit } }, failed)}
                      >
                        {t(`shisha.${deposit}`, { amount: format.money(s.depositFils) })}
                      </Button>
                    ))
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {starting && (
        <Start
          flavours={board.flavours}
          zones={board.zones}
          suggested={board.depositFils}
          onClose={() => setStarting(false)}
        />
      )}
    </div>
  )
}

/** The bills a pipe can go on: everything still open in this branch. */
function useBills() {
  const t = useT('nightlife')
  const board = useApi(orderingApi.board, { live: ['ordering'] })
  return (board.data?.orders ?? []).map((o) => ({
    value: o.id,
    label: [t('shisha.bill_number', { number: o.number }), o.customerName].filter(Boolean).join(' · '),
  }))
}

/** Whether the session is on a bill, and the ways to put it there. */
function Billing({ session }: { session: ShishaSession }) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const bills = useBills()
  const tie = useAction(nightlifeApi.shishaOrder, { refreshes: REFRESH })
  if (!session.orderId) {
    return (
      <SelectField
        label={t('shisha.bill')}
        value=""
        onChange={(e) =>
          tie.mutate(
            { params: { id: session.id }, body: { orderId: e.target.value } },
            { onError: (error) => toast('error', errorText(error)) },
          )
        }
        options={[{ value: '', label: t('shisha.billing_no_order') }, ...bills]}
      />
    )
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className={session.billing === 'not_billed' ? 'font-medium text-warn' : 'text-sm text-ink-soft'}>
        {t(`shisha.billing_${session.billing}`, { number: session.orderNumber ?? 0 })}
      </p>
      {session.billing !== 'paid' && (
        <LinkButton size="lg" variant="secondary" to={`/pos/order/${session.orderId}`}>
          {t('vip.order')}
        </LinkButton>
      )}
    </div>
  )
}

function Start({
  flavours,
  zones,
  suggested,
  onClose,
}: {
  flavours: string[]
  zones: ShishaBoard['zones']
  suggested: number
  onClose: () => void
}) {
  const t = useT('nightlife')
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  const [label, setLabel] = useState('')
  const [flavour, setFlavour] = useState(flavours[0] ?? '')
  const [seats, setSeats] = useState('1')
  const [aged, setAged] = useState(false)
  const [orderId, setOrderId] = useState('')
  const [zone, setZone] = useState(zones[0]?.name ?? '')
  const bills = useBills()
  const [deposit, setDeposit] = useState<number | null>(suggested || null)
  const [method, setMethod] = useState<'cash' | 'card'>('cash')
  // One number for one dialog: sent again, the deposit is taken once.
  const [paymentId] = useState(newId)
  const start = useAction(nightlifeApi.startShisha, { refreshes: REFRESH, once: true, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('shisha.start')}
      footer={
        <Button
          size="lg"
          busy={start.isPending}
          disabled={!label.trim() || !flavour.trim() || !Number(seats)}
          onClick={() =>
            start.mutate(
              {
                body: {
                  label,
                  flavour,
                  seats: Number(seats),
                  zone: zone || null,
                  ageChecked: aged,
                  orderId: orderId || null,
                  deposit: deposit ? { paymentId, amountFils: deposit, method } : null,
                },
              },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('shisha.start')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField
          label={t('shisha.label')}
          value={label}
          autoFocus
          onChange={(e) => setLabel(e.target.value)}
        />
        {flavours.length > 0 ? (
          <SelectField
            label={t('shisha.flavour')}
            value={flavour}
            onChange={(e) => setFlavour(e.target.value)}
            options={flavours.map((f) => ({ value: f, label: f }))}
          />
        ) : (
          <TextField
            label={t('shisha.flavour')}
            value={flavour}
            onChange={(e) => setFlavour(e.target.value)}
          />
        )}
        {zones.length > 0 && (
          <SelectField
            label={t('shisha.zone')}
            value={zone}
            onChange={(e) => setZone(e.target.value)}
            options={zones.map((z) => ({ value: z.name, label: t('shisha.zone_used', z) }))}
          />
        )}
        <TextField
          label={t('shisha.seats')}
          value={seats}
          dir="ltr"
          inputMode="numeric"
          onChange={(e) => setSeats(e.target.value.replace(/\D/g, ''))}
        />
        <MoneyField label={t('shisha.deposit')} value={deposit} onChange={setDeposit} />
        {deposit ? (
          <SelectField
            label={t('shisha.paid_by')}
            value={method}
            onChange={(e) => setMethod(e.target.value as 'cash' | 'card')}
            options={[
              { value: 'cash', label: t('shisha.cash') },
              { value: 'card', label: t('shisha.card') },
            ]}
          />
        ) : null}
        <SelectField
          label={t('shisha.bill')}
          value={orderId}
          onChange={(e) => setOrderId(e.target.value)}
          options={[{ value: '', label: t('shisha.bill_later') }, ...bills]}
        />
        <CheckboxField label={t('shisha.age')} checked={aged} onChange={setAged} />
      </div>
    </Dialog>
  )
}
