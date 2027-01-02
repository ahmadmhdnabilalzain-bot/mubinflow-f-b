import { type BodyOf, channelsApi, type Delivery, DRIVER_DOCUMENTS, type Driver } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { useLeaveAnyway } from '@/features/channels/leave-anyway.tsx'
import { RiderChecks } from '@/features/channels/rider-checks'
import { fileUrl, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  Tabs,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { CallCourier, CourierState } from './courier-booking.tsx'
import { Couriers } from './couriers.tsx'

const REFRESH = [channelsApi.deliveries]

export default function DriversPage() {
  const t = useT('channels')
  const { can } = useSession()
  const [search, setSearch] = useSearchParams()
  const board = useApi(channelsApi.deliveries, { live: ['channels', 'ordering'] })
  const asked = search.get('tab')
  const tab = asked === 'people' || asked === 'pay' || asked === 'couriers' ? asked : 'deliveries'
  return (
    <>
      <PageHeader title={t('drivers.title')} intro={t('drivers.intro')} />
      <QueryView query={board}>
        {({ deliveries, drivers, me, proofRequired }) => {
          const list = <Deliveries deliveries={deliveries} drivers={drivers} />
          if (!can('channels.dispatch') && !can('channels.manage'))
            return <Deliveries deliveries={deliveries} drivers={drivers} mine={me !== null} />
          return (
            <Tabs
              value={tab}
              onChange={(next) => setSearch({ tab: next }, { replace: true })}
              tabs={[
                { key: 'deliveries', label: t('drivers.deliveries'), content: list },
                { key: 'people', label: t('drivers.people'), content: <People drivers={drivers} /> },
                ...(can('channels.manage')
                  ? [{ key: 'pay', label: t('drivers.pay'), content: <Pay proofRequired={proofRequired} /> }]
                  : []),
                { key: 'couriers', label: t('courier.tab'), content: <Couriers /> },
              ]}
            />
          )
        }}
      </QueryView>
    </>
  )
}

function Deliveries({
  deliveries,
  drivers,
  mine,
}: {
  deliveries: Delivery[]
  drivers: Driver[]
  mine?: boolean
}) {
  const t = useT('channels')
  if (deliveries.length === 0) {
    return <EmptyState title={t(mine ? 'drivers.none_mine' : 'drivers.none_deliveries')} />
  }
  return (
    <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
      {deliveries.map((d) => (
        <DeliveryCard key={d.orderId} delivery={d} drivers={drivers} />
      ))}
    </div>
  )
}

function DeliveryCard({ delivery: d, drivers }: { delivery: Delivery; drivers: Driver[] }) {
  const t = useT('channels')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('channels')
  const { can } = useSession()
  const [failing, setFailing] = useState(false)
  const [reason, setReason] = useState('')
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const assign = useAction(channelsApi.assign, { refreshes: REFRESH })
  const state = useAction(channelsApi.deliveryState, { refreshes: REFRESH, onDone: () => setFailing(false) })
  const id = { id: d.orderId }
  const early = useLeaveAnyway()
  type Move = BodyOf<typeof channelsApi.deliveryState>
  const move = (body: Move) =>
    state.mutate(
      { params: id, body },
      { onError: (e) => early.refused(e, () => move({ ...body, anyway: true })) || failed.onError(e) },
    )
  const movable = d.state === 'waiting' || d.state === 'assigned' || d.state === 'failed'
  return (
    <article
      aria-label={t('delivery.order', { number: d.orderNumber })}
      className="grid gap-3 rounded-card border border-line bg-surface p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('delivery.order', { number: d.orderNumber })}</h2>
        <Badge tone={d.state === 'delivered' ? 'good' : d.state === 'failed' ? 'warn' : 'neutral'}>
          {t(`delivery.state.${d.state}`)}
        </Badge>
      </header>
      {d.reason && (
        <p className="rounded-control bg-warn-soft p-3 text-warn">
          <bdi>{d.reason}</bdi>
        </p>
      )}
      {early.dialog}
      <div>
        <p className="font-medium">{d.address}</p>
        <p className="text-ink-soft">
          {d.customerName}{' '}
          {d.phone && (
            <a className="underline" href={`tel:${d.phone}`} dir="ltr">
              {d.phone}
            </a>
          )}
        </p>
      </div>
      <p>
        {d.state === 'delivered'
          ? d.cashHeldFils > 0 && `${t('drivers.cash')}: ${format.money(d.cashHeldFils)}`
          : d.toCollectFils > 0
            ? t('delivery.collect', { amount: format.money(d.toCollectFils) })
            : t('delivery.paid')}
      </p>
      {(d.proofName || d.proofFileId) && (
        <p className="text-sm text-ink-soft">
          {d.proofName && t('delivery.taken_by', { name: d.proofName })}{' '}
          {d.proofFileId && can('channels.dispatch') && (
            <a className="underline" href={fileUrl(d.proofFileId)} target="_blank" rel="noreferrer">
              {t('delivery.picture')}
            </a>
          )}
        </p>
      )}
      {d.foodReady && d.state !== 'delivered' && <Badge tone="good">{t('delivery.food_ready')}</Badge>}
      {d.overTime && <Badge tone="warn">{t('drivers.over_time')}</Badge>}
      {d.courier && <CourierState orderId={d.orderId} job={d.courier} />}
      {can('channels.dispatch') && movable && !d.courier && !d.driverId && <CallCourier delivery={d} />}
      {can('channels.dispatch') && movable && !d.courier ? (
        <SelectField
          label={t('delivery.driver')}
          placeholder={t('delivery.nobody')}
          value={d.driverId ?? ''}
          onChange={(e) => assign.mutate({ params: id, body: { driverId: e.target.value || null } }, failed)}
          options={drivers
            .filter((x) => x.active || x.id === d.driverId)
            .map((x) => ({ value: x.id, label: x.name, disabled: x.blocked !== null }))}
        />
      ) : (
        d.driverName && <p className="text-ink-soft">{d.driverName}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {d.driverId && (d.state === 'assigned' || d.state === 'failed') && (
          <Button size="lg" busy={state.isPending} onClick={() => move({ state: 'out' })}>
            {t('delivery.out')}
          </Button>
        )}
        {!d.courier && (d.state === 'out' || d.state === 'assigned') && (
          <>
            <Button
              size="lg"
              variant={d.state === 'out' ? 'primary' : 'secondary'}
              onClick={() => move({ state: 'delivered' })}
            >
              {t('delivery.delivered')}
            </Button>
            <Button size="lg" variant="quiet" onClick={() => setFailing(true)}>
              {t('delivery.failed')}
            </Button>
          </>
        )}
        {d.trackingUrl && d.state !== 'delivered' && (
          <Button
            variant="secondary"
            onClick={() =>
              navigator.clipboard
                .writeText(d.trackingUrl ?? '')
                .then(() => toast('done', t('delivery.linked')))
                .catch(() => {})
            }
          >
            {t('delivery.link')}
          </Button>
        )}
      </div>
      <Dialog
        open={failing}
        onClose={() => setFailing(false)}
        title={t('delivery.failed')}
        footer={
          <Button
            size="lg"
            disabled={!reason.trim()}
            onClick={() => state.mutate({ params: id, body: { state: 'failed', reason } }, failed)}
          >
            {t('delivery.failed')}
          </Button>
        }
      >
        <TextField label={t('delivery.why')} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Dialog>
    </article>
  )
}

function PermitRule() {
  const t = useT('channels')
  const rules = useApi(channelsApi.driverRules)
  const save = useAction(channelsApi.saveDriverRules, {
    refreshes: [channelsApi.driverRules, channelsApi.deliveries],
  })
  if (!rules.data) return null
  return (
    <div className="grid gap-1">
      <Toggle
        label={t('drivers.permit_needed')}
        checked={rules.data.permitNeeded}
        onChange={(permitNeeded) => save.mutate({ body: { ...rules.data, permitNeeded } })}
      />
      <p className="text-sm text-ink-soft">{t('drivers.permit_hint')}</p>
      <Toggle
        label={t('drivers.controlled')}
        checked={rules.data.temperatureControlled ?? false}
        onChange={(temperatureControlled) => save.mutate({ body: { ...rules.data, temperatureControlled } })}
      />
      <p className="text-sm text-ink-soft">{t('drivers.controlled_hint')}</p>
      <Toggle
        label={t('drivers.midday_ban')}
        checked={rules.data.middayBan}
        onChange={(middayBan) => save.mutate({ body: { ...rules.data, middayBan } })}
      />
      <p className="text-sm text-ink-soft">{t('drivers.midday_ban_hint')}</p>
    </div>
  )
}

function People({ drivers }: { drivers: Driver[] }) {
  const t = useT('channels')
  const format = useFormat()
  const { can } = useSession()
  const [editing, setEditing] = useState<Driver | 'new' | null>(null)
  const [taking, setTaking] = useState<Driver | null>(null)
  const [floating, setFloating] = useState<Driver | null>(null)
  const add = can('channels.manage') ? (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
      {t('drivers.add')}
    </Button>
  ) : undefined
  const comma = useT('ordering')('list_comma')
  const what = (list: Driver['expired']) => list.map((d) => t(`document.${d}`)).join(comma)
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        {add}
        <ExportButton
          fileName={t('drivers.title')}
          rows={drivers}
          columns={[
            { header: t('drivers.name'), value: (d) => d.name },
            { header: t('drivers.phone'), value: (d) => d.phone ?? '' },
            { header: t('drivers.plate'), value: (d) => d.plate ?? '' },
            { header: t('drivers.cash'), kind: 'money', value: (d) => d.cashToHandInFils },
            ...DRIVER_DOCUMENTS.map((doc) => ({
              header: t(`document.${doc}`),
              kind: 'date' as const,
              value: (d: Driver) => d.expires[doc] ?? null,
            })),
          ]}
        />
        <PrintButton />
      </div>
      {can('channels.manage') && <PermitRule />}
      {drivers.length === 0 ? (
        <EmptyState title={t('drivers.none')} action={add} />
      ) : (
        <Table
          caption={t('drivers.people')}
          rows={drivers}
          rowKey={(d) => d.id}
          onOpen={can('channels.manage') ? setEditing : undefined}
          openLabel={(d) => t('drivers.edit', { name: d.name })}
          columns={[
            { key: 'name', header: t('drivers.name'), cell: (d) => d.name },
            {
              key: 'out',
              header: t('drivers.out'),
              align: 'end',
              optional: true,
              cell: (d) => d.openDeliveries,
            },
            {
              key: 'rider',
              header: t('rider.column'),
              cell: (d) => <RiderChecks rider={d} mayCheck={can('channels.dispatch')} />,
            },
            {
              key: 'papers',
              header: t('drivers.papers'),
              cell: (d) =>
                d.expired.length > 0 ? (
                  <span className="text-warn">{t('drivers.expired', { what: what(d.expired) })}</span>
                ) : d.expiringSoon.length > 0 ? (
                  <span className="text-warn">{t('drivers.expiring', { what: what(d.expiringSoon) })}</span>
                ) : (
                  t('drivers.papers_ok')
                ),
            },
            {
              key: 'cash',
              header: t('drivers.cash'),
              align: 'end',
              cell: (d) =>
                d.cashToHandInFils + d.floatFils > 0 && can('channels.dispatch') ? (
                  <Button
                    size="lg"
                    variant="secondary"
                    onClick={(event) => {
                      event.stopPropagation()
                      setTaking(d)
                    }}
                  >
                    {t('cash.take')} · {format.money(d.cashToHandInFils + d.floatFils)}
                  </Button>
                ) : (
                  format.money(d.cashToHandInFils + d.floatFils)
                ),
            },
            ...(can('channels.dispatch') && can('payments.drawer')
              ? [
                  {
                    key: 'float',
                    header: t('float.title'),
                    align: 'end' as const,
                    cell: (d: Driver) => (
                      <Button
                        size="lg"
                        variant="quiet"
                        onClick={(event) => {
                          event.stopPropagation()
                          setFloating(d)
                        }}
                      >
                        {t('float.give')}
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
        />
      )}
      {editing && (
        <DriverDialog driver={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
      {taking && <CashDialog driver={taking} onClose={() => setTaking(null)} />}
      {floating && <FloatDialog driver={floating} onClose={() => setFloating(null)} />}
    </div>
  )
}

function CashDialog({ driver, onClose }: { driver: Driver; onClose: () => void }) {
  const t = useT('channels')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('channels')
  const board = useApi(channelsApi.deliveries)
  const held = (board.data?.deliveries ?? []).filter((d) => d.driverId === driver.id && d.cashHeldFils > 0)
  const expected = held.reduce((s, d) => s + d.cashHeldFils, 0) + driver.floatFils
  const [counted, setCounted] = useState<number | null>(null)
  const take = useAction(channelsApi.handInCash, {
    refreshes: REFRESH,
    onDone: ({ differenceFils }) => {
      toast(
        differenceFils === 0 ? 'done' : 'error',
        differenceFils === 0 ? t('cash.done') : t('cash.differs', { amount: format.money(differenceFils) }),
      )
      onClose()
    },
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('cash.title', { name: driver.name })}
      description={t('cash.drawer')}
      footer={
        <Button
          size="lg"
          disabled={counted === null || (held.length === 0 && driver.floatFils === 0)}
          busy={take.isPending}
          onClick={() =>
            take.mutate(
              {
                params: { id: driver.id },
                body: { countedFils: counted ?? 0, orderIds: held.map((d) => d.orderId) },
              },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('cash.take')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <ul>
          {held.map((d) => (
            <li key={d.orderId} className="flex justify-between">
              <span>{t('delivery.order', { number: d.orderNumber })}</span>
              <span className="num">{format.money(d.cashHeldFils)}</span>
            </li>
          ))}
          {driver.floatFils > 0 && (
            <li className="flex justify-between">
              <span>{t('float.title')}</span>
              <span className="num">{format.money(driver.floatFils)}</span>
            </li>
          )}
        </ul>
        <p className="font-semibold">{t('cash.expected', { amount: format.money(expected) })}</p>
        <MoneyField label={t('cash.counted')} value={counted} onChange={setCounted} autoFocus />
      </div>
    </Dialog>
  )
}

function FloatDialog({ driver, onClose }: { driver: Driver; onClose: () => void }) {
  const t = useT('channels')
  const toast = useToast()
  const errorText = useErrorText('channels')
  const [amount, setAmount] = useState<number | null>(null)
  const give = useAction(channelsApi.giveFloat, { refreshes: REFRESH, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('float.to', { name: driver.name })}
      description={t('float.hint')}
      footer={
        <Button
          size="lg"
          disabled={!amount}
          busy={give.isPending}
          onClick={() =>
            give.mutate(
              { params: { id: driver.id }, body: { amountFils: amount ?? 0 } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('float.give')}
        </Button>
      }
    >
      <MoneyField label={t('float.amount')} value={amount} onChange={setAmount} autoFocus />
    </Dialog>
  )
}

/** What trips and hours earned, to hand to payroll. */
function Pay({ proofRequired }: { proofRequired: boolean }) {
  const t = useT('channels')
  const format = useFormat()
  const today = new Date().toISOString().slice(0, 10)
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`)
  const [to, setTo] = useState(today)
  const report = useApi(channelsApi.driverPay, { query: { from, to }, live: ['channels'] })
  const save = useAction(channelsApi.saveDriverSettings, { refreshes: REFRESH })
  const rows = report.data ?? []
  const hours = (minutes: number) => format.number(Math.round(minutes / 6) / 10)
  return (
    <div className="grid gap-4">
      <CheckboxField
        label={t('pay.proof')}
        checked={proofRequired}
        onChange={(on) => save.mutate({ body: { proofRequired: on } })}
      />
      <div className="flex flex-wrap items-end gap-2">
        <TextField label={t('pay.from')} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <TextField label={t('pay.to')} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <ExportButton
          fileName={t('drivers.pay')}
          rows={rows}
          columns={[
            { header: t('drivers.name'), value: (r) => r.name },
            { header: t('pay.trips'), value: (r) => r.trips },
            { header: t('pay.deliveries'), value: (r) => r.deliveries },
            { header: t('pay.hours'), value: (r) => Math.round(r.minutes / 6) / 10 },
            { header: t('pay.total'), kind: 'money', value: (r) => r.totalFils },
            { header: t('drivers.tips'), kind: 'money', value: (r) => r.tipsFils },
          ]}
        />
        <PrintButton />
      </div>
      {rows.length === 0 ? (
        <EmptyState title={t('pay.none')} />
      ) : (
        <Table
          caption={t('drivers.pay')}
          rows={rows}
          rowKey={(r) => r.driverId}
          columns={[
            { key: 'name', header: t('drivers.name'), cell: (r) => r.name },
            { key: 'trips', header: t('pay.trips'), align: 'end', cell: (r) => format.number(r.trips) },
            {
              key: 'deliveries',
              header: t('pay.deliveries'),
              align: 'end',
              optional: true,
              cell: (r) => format.number(r.deliveries),
            },
            { key: 'hours', header: t('pay.hours'), align: 'end', cell: (r) => hours(r.minutes) },
            { key: 'total', header: t('pay.total'), align: 'end', cell: (r) => format.money(r.totalFils) },
            { key: 'tips', header: t('drivers.tips'), align: 'end', cell: (r) => format.money(r.tipsFils) },
          ]}
        />
      )}
    </div>
  )
}

function DriverDialog({ driver, onClose }: { driver: Driver | null; onClose: () => void }) {
  const t = useT('channels')
  const toast = useToast()
  const errorText = useErrorText('channels')
  const [id] = useState(() => driver?.id ?? newId())
  const users = useApi(channelsApi.driverUsers)
  const [name, setName] = useState(driver?.name ?? '')
  const [phone, setPhone] = useState(driver?.phone ?? '')
  const [plate, setPlate] = useState(driver?.plate ?? '')
  const [userId, setUserId] = useState(driver?.userId ?? '')
  const [expires, setExpires] = useState<Driver['expires']>(driver?.expires ?? {})
  const [consent, setConsent] = useState(driver?.middayConsentOn ?? '')
  const [vehicle, setVehicle] = useState<Driver['vehicle']>(driver?.vehicle ?? 'motorcycle')
  const [vehicleYear, setVehicleYear] = useState(driver?.vehicleYear ? String(driver.vehicleYear) : '')
  const [birthDate, setBirthDate] = useState(driver?.birthDate ?? '')
  const [active, setActive] = useState(driver?.active ?? true)
  const [perTrip, setPerTrip] = useState<number | null>(driver?.payPerTripFils ?? 0)
  const [perHour, setPerHour] = useState<number | null>(driver?.payPerHourFils ?? 0)
  const save = useAction(channelsApi.saveDriver, { refreshes: REFRESH, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={driver ? t('drivers.edit', { name: driver.name }) : t('drivers.add')}
      footer={
        <Button
          disabled={!name.trim()}
          busy={save.isPending}
          onClick={() =>
            save.mutate(
              {
                params: { id },
                body: {
                  name,
                  phone,
                  plate,
                  userId: userId || null,
                  expires,
                  active,
                  payPerTripFils: perTrip ?? 0,
                  payPerHourFils: perHour ?? 0,
                  middayConsentOn: consent || null,
                  vehicle,
                  vehicleYear: vehicleYear ? Number(vehicleYear) : null,
                  birthDate: birthDate || null,
                },
              },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('save')}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('drivers.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('drivers.phone')}
          value={phone}
          dir="ltr"
          onChange={(e) => setPhone(e.target.value)}
        />
        <TextField label={t('drivers.plate')} value={plate} onChange={(e) => setPlate(e.target.value)} />
        <SelectField
          label={t('rider.vehicle')}
          value={vehicle}
          onChange={(e) => setVehicle(e.target.value as Driver['vehicle'])}
          options={(['motorcycle', 'car', 'bicycle'] as const).map((v) => ({
            value: v,
            label: t(`rider.vehicle.${v}`),
          }))}
        />
        <TextField
          label={t('rider.vehicle_year')}
          type="number"
          inputMode="numeric"
          value={vehicleYear}
          onChange={(e) => setVehicleYear(e.target.value)}
        />
        <TextField
          label={t('rider.birth_date')}
          type="date"
          value={birthDate}
          onChange={(e) => setBirthDate(e.target.value)}
        />
        <SelectField
          label={t('drivers.user')}
          placeholder={t('drivers.nobody')}
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          options={(users.data ?? []).map((u) => ({ value: u.id, label: u.name }))}
        />
        {DRIVER_DOCUMENTS.map((doc) => (
          <TextField
            key={doc}
            type="date"
            label={t('drivers.expires', { document: t(`document.${doc}`) })}
            value={expires[doc] ?? ''}
            onChange={(e) => setExpires({ ...expires, [doc]: e.target.value || null })}
          />
        ))}
        <TextField
          label={t('drivers.midday_consent')}
          hint={t('drivers.midday_consent_hint')}
          type="date"
          value={consent}
          onChange={(e) => setConsent(e.target.value)}
        />
        <MoneyField label={t('pay.per_trip')} value={perTrip} onChange={setPerTrip} />
        <MoneyField label={t('pay.per_hour')} value={perHour} onChange={setPerHour} />
        <CheckboxField label={t('drivers.active')} checked={active} onChange={setActive} />
      </div>
    </Dialog>
  )
}
