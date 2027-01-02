import { floorApi, orderingApi, type ValetTicket, valetApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { renderSVG } from 'uqr'
import { useSession } from '@/entities/session'
import { NightHeader } from '@/features/nightlife/night-header.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [valetApi.list]

export default function ValetPage() {
  const t = useT('nightlife')
  const cars = useApi(valetApi.list, { live: ['nightlife'] })
  const [shown, setShown] = useState<ValetTicket | null>(null)
  return (
    <div className="flex h-full flex-col">
      <NightHeader title={t('valet.title')} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <div className="mx-auto grid max-w-2xl gap-4">
          <TakeIn onTaken={setShown} />
          <QueryView query={cars}>
            {(list) =>
              list.length === 0 ? (
                <EmptyState title={t('valet.empty')} />
              ) : (
                <ul className="grid gap-2">
                  {list.map((car) => (
                    <Car key={car.id} car={car} onLink={() => setShown(car)} />
                  ))}
                </ul>
              )
            }
          </QueryView>
        </div>
      </div>
      {shown && <GuestLink car={shown} onClose={() => setShown(null)} />}
    </div>
  )
}

function TakeIn({ onTaken }: { onTaken: (car: ValetTicket) => void }) {
  const t = useT('nightlife')
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const { can } = useSession()
  const [plate, setPlate] = useState('')
  const [car, setCar] = useState('')
  const [orderId, setOrderId] = useState('')
  // Only whoever may see orders can tie a car to one here; the till can do it too.
  const board = useApi(orderingApi.board, { enabled: can('ordering.take_orders'), live: ['ordering'] })
  const tables = useApi(floorApi.listTables, { enabled: can('ordering.take_orders') })
  const park = useAction(valetApi.park, {
    refreshes: REFRESH,
    once: true,
    onDone: (ticket) => {
      setPlate('')
      setCar('')
      setOrderId('')
      onTaken(ticket)
    },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!plate.trim()) return
    park.mutate(
      { body: { plate, car: car || null, orderId: orderId || null } },
      {
        onError: (err) => {
          const here = err.code === 'plate_here' ? Number(err.details.number) : null
          toast('error', here === null ? errorText(err) : t('errors.plate_here', { number: here }))
        },
      },
    )
  }
  const bills = (board.data?.orders ?? []).map((o) => ({
    value: o.id,
    label: [`#${o.number}`, ...o.tableIds.map((id) => tables.data?.find((x) => x.id === id)?.name)]
      .filter(Boolean)
      .join(' '),
  }))
  return (
    <form
      onSubmit={submit}
      className="grid gap-3 rounded-card border border-line bg-surface p-3 sm:grid-cols-3"
    >
      <TextField
        label={t('valet.plate')}
        value={plate}
        dir="ltr"
        onChange={(e) => setPlate(e.target.value)}
      />
      <TextField label={t('valet.car')} value={car} onChange={(e) => setCar(e.target.value)} />
      {bills.length > 0 && (
        <SelectField
          label={t('valet.bill')}
          value={orderId}
          onChange={(e) => setOrderId(e.target.value)}
          options={[{ value: '', label: t('valet.no_bill') }, ...bills]}
        />
      )}
      <Button
        type="submit"
        size="lg"
        className="sm:col-span-3"
        busy={park.isPending}
        disabled={!plate.trim()}
      >
        {t('valet.take_in')}
      </Button>
    </form>
  )
}

function Car({ car, onLink }: { car: ValetTicket; onLink: () => void }) {
  const t = useT('nightlife')
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const mark = useAction(valetApi.mark, { refreshes: REFRESH })
  const to = (status: 'ready' | 'returned') =>
    mark.mutate(
      { params: { id: car.id }, body: { status } },
      { onError: (e) => toast('error', errorText(e)) },
    )
  return (
    <li
      data-car={car.number}
      className={`grid gap-2 rounded-card border p-3 ${car.status === 'asked' ? 'border-brand bg-brand-soft' : 'border-line bg-surface'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xl font-semibold">
          <span className="num">{car.number}</span> · <bdi dir="ltr">{car.plate}</bdi>
        </span>
        <Badge tone={car.status === 'asked' ? 'warn' : car.status === 'ready' ? 'good' : 'neutral'}>
          {t(`valet.status.${car.status}`)}
        </Badge>
      </div>
      {(car.car || car.tableNames.length > 0) && (
        <p className="text-ink-soft">
          <bdi>{car.car}</bdi> {car.tableNames.join(', ')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {car.status !== 'ready' && (
          <Button size="lg" busy={mark.isPending} onClick={() => to('ready')}>
            {t('valet.at_door')}
          </Button>
        )}
        <Button size="lg" variant="secondary" busy={mark.isPending} onClick={() => to('returned')}>
          {t('valet.give_back')}
        </Button>
        <Button size="lg" variant="quiet" onClick={onLink}>
          {t('valet.guest_code')}
        </Button>
      </div>
    </li>
  )
}

/** The guest scans this with their own phone, and asks for the car from there. */
function GuestLink({ car, onClose }: { car: ValetTicket; onClose: () => void }) {
  const t = useT('nightlife')
  return (
    <Dialog open onClose={onClose} size="sm" title={t('valet.number', { number: car.number })}>
      <div className="grid justify-items-center gap-3 text-center">
        <img
          className="size-56 rounded-card border border-line bg-white p-2"
          alt={t('valet.guest_code')}
          src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(car.url))}`}
        />
        <p className="text-ink-soft">{t('valet.scan')}</p>
        <a
          className="break-all text-sm text-brand underline"
          href={car.url}
          target="_blank"
          rel="noreferrer"
          dir="ltr"
        >
          {car.url}
        </a>
      </div>
    </Dialog>
  )
}
