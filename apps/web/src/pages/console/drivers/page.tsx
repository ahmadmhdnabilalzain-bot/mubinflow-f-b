import { channelsApi, type Delivery, DRIVER_DOCUMENTS, type Driver } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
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

const REFRESH = [channelsApi.deliveries]

export default function DriversPage() {
  const t = useT('channels')
  const { can } = useSession()
  const [search, setSearch] = useSearchParams()
  const board = useApi(channelsApi.deliveries, { live: ['channels', 'ordering'] })
  const tab = search.get('tab') === 'people' ? 'people' : 'deliveries'
  return (
    <>
      <PageHeader title={t('drivers.title')} intro={t('drivers.intro')} />
      <QueryView query={board}>
        {({ deliveries, drivers, me }) => {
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
      {d.foodReady && d.state !== 'delivered' && <Badge tone="good">{t('delivery.food_ready')}</Badge>}
      {can('channels.dispatch') && movable ? (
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
          <Button
            size="lg"
            busy={state.isPending}
            onClick={() => state.mutate({ params: id, body: { state: 'out' } }, failed)}
          >
            {t('delivery.out')}
          </Button>
        )}
        {(d.state === 'out' || d.state === 'assigned') && (
          <>
            <Button
              size="lg"
              variant={d.state === 'out' ? 'primary' : 'secondary'}
              onClick={() => state.mutate({ params: id, body: { state: 'delivered' } }, failed)}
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
        onChange={(permitNeeded) => save.mutate({ body: { permitNeeded } })}
      />
      <p className="text-sm text-ink-soft">{t('drivers.permit_hint')}</p>
    </div>
  )
}

function People({ drivers }: { drivers: Driver[] }) {
  const t = useT('channels')
  const format = useFormat()
  const { can } = useSession()
  const [editing, setEditing] = useState<Driver | 'new' | null>(null)
  const [taking, setTaking] = useState<Driver | null>(null)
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
                d.cashToHandInFils > 0 && can('channels.dispatch') ? (
                  <Button
                    size="lg"
                    variant="secondary"
                    onClick={(event) => {
                      event.stopPropagation()
                      setTaking(d)
                    }}
                  >
                    {t('cash.take')} · {format.money(d.cashToHandInFils)}
                  </Button>
                ) : (
                  format.money(d.cashToHandInFils)
                ),
            },
          ]}
        />
      )}
      {editing && (
        <DriverDialog driver={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
      {taking && <CashDialog driver={taking} onClose={() => setTaking(null)} />}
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
  const expected = held.reduce((s, d) => s + d.cashHeldFils, 0)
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
          disabled={counted === null || held.length === 0}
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
        </ul>
        <p className="font-semibold">{t('cash.expected', { amount: format.money(expected) })}</p>
        <MoneyField label={t('cash.counted')} value={counted} onChange={setCounted} autoFocus />
      </div>
    </Dialog>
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
  const [active, setActive] = useState(driver?.active ?? true)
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
              { params: { id }, body: { name, phone, plate, userId: userId || null, expires, active } },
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
        <CheckboxField label={t('drivers.active')} checked={active} onChange={setActive} />
      </div>
    </Dialog>
  )
}
