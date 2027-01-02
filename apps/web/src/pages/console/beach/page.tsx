import { type BeachDay, hotelApi, SPOT_KINDS, type Spot, type SpotBooking } from '@mubinflow/contracts'
import { businessDay, newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { CountField, ItemPicker } from '@/features/segments/common.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  Dialog,
  EmptyState,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

type Open = { booking: SpotBooking; spot: Spot | null } | { book: Spot | null } | { spot: Spot | null }

export default function BeachPage() {
  const { branch } = useSession()
  const t = useT('segments')
  const may = useSession().can('segments.setup')
  const [day, setDay] = useState(() => businessDay(new Date(), branch.closingHour))
  const [open, setOpen] = useState<Open | null>(null)
  const query = useApi(hotelApi.beachDay, { query: { day }, live: ['segments'] })
  return (
    <>
      <PageHeader
        title={t('beach.title')}
        intro={t('beach.intro')}
        actions={
          <>
            <Button onClick={() => setOpen({ book: null })}>{t('beach.sell_pass')}</Button>
            {may && (
              <Button variant="secondary" onClick={() => setOpen({ spot: null })}>
                {t('beach.add_spot')}
              </Button>
            )}
          </>
        }
      />
      <div className="mb-4 w-52">
        <TextField
          label={t('day')}
          type="date"
          value={day}
          onChange={(e) => e.target.value && setDay(e.target.value)}
        />
      </div>
      <QueryView query={query}>{(data) => <BeachMap data={data} onOpen={setOpen} />}</QueryView>
      {may && <OnlineSettings />}
      {open && 'book' in open && <BookForm day={day} spot={open.book} onClose={() => setOpen(null)} />}
      {open && 'booking' in open && (
        <Booking {...open} may={may} onEdit={(spot) => setOpen({ spot })} onClose={() => setOpen(null)} />
      )}
      {open && 'spot' in open && !('booking' in open) && (
        <SpotForm start={open.spot} onClose={() => setOpen(null)} />
      )}
    </>
  )
}

function BeachMap({ data, onOpen }: { data: BeachDay; onOpen: (open: Open) => void }) {
  const localName = useLocalName()
  const t = useT('segments')
  const may = useSession().can('segments.setup')
  const bySpot = new Map(data.bookings.filter((b) => b.spotId).map((b) => [b.spotId, b]))
  const passes = data.bookings.filter((b) => !b.spotId)
  const spots = data.spots.filter((s) => s.active || may)
  const free = spots.filter((s) => s.active && !bySpot.has(s.id)).length
  const columns = Math.max(1, ...spots.map((s) => s.col))
  return (
    <div className="grid gap-5">
      {spots.length === 0 ? (
        <EmptyState
          title={t('beach.no_spots')}
          body={t('beach.no_spots_body')}
          action={may && <Button onClick={() => onOpen({ spot: null })}>{t('beach.add_spot')}</Button>}
        />
      ) : (
        <>
          <p className="text-lg font-semibold">
            {t('beach.free', { free, all: spots.filter((s) => s.active).length })}
          </p>
          {/* The map scrolls by itself on a phone, never the page. */}
          <div className="overflow-x-auto pb-2">
            <ul
              aria-label={t('beach.map')}
              className="grid gap-2"
              style={{ gridTemplateColumns: `repeat(${columns}, minmax(6.5rem, 11rem))` }}
            >
              {spots.map((s) => {
                const booking = bySpot.get(s.id)
                return (
                  <li key={s.id} style={{ gridColumn: s.col, gridRow: s.row }}>
                    <button
                      type="button"
                      onClick={() => onOpen(booking ? { booking, spot: s } : { book: s })}
                      disabled={!s.active && !may}
                      className={cx(
                        'grid min-h-20 w-full content-center rounded-card border-2 px-2 py-2 text-center',
                        !s.active
                          ? 'border-dashed border-line bg-sunken text-ink-soft'
                          : booking
                            ? booking.paid
                              ? 'border-brand bg-brand text-on-brand'
                              : 'border-warn bg-warn-soft'
                            : 'border-line bg-surface hover:bg-sunken',
                      )}
                    >
                      <span className="font-semibold">{s.name}</span>
                      <span className="text-sm">
                        {!s.active
                          ? t('off')
                          : booking
                            ? booking.status === 'arrived'
                              ? `${booking.name} ✓`
                              : booking.name
                            : t(`beach.kind.${s.kind}`)}
                      </span>
                      {booking && !booking.paid && (
                        <span className="text-sm font-medium">{t('beach.not_paid')}</span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        </>
      )}
      {passes.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">{t('beach.passes')}</h2>
          <ul className="grid gap-2 sm:max-w-xl">
            {passes.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  className="flex min-h-14 w-full items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 text-start hover:bg-sunken"
                  onClick={() => onOpen({ booking: b, spot: null })}
                >
                  <span>
                    {b.name} ·{' '}
                    {b.passName && <bdi>{localName({ name: b.passName, nameAr: b.passNameAr })} · </bdi>}
                    {t('people', { count: b.persons })}
                  </span>
                  <Badge tone={b.paid ? 'good' : 'warn'}>{t(b.paid ? 'paid' : 'beach.not_paid')}</Badge>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function BookForm({ day, spot, onClose }: { day: string; spot: Spot | null; onClose: () => void }) {
  const t = useT('segments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('segments')
  const navigate = useNavigate()
  const [id] = useState(newId)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [persons, setPersons] = useState<number | null>(spot ? 2 : 1)
  const [itemId, setItemId] = useState('')
  const book = useAction(hotelApi.book, { refreshes: [hotelApi.beachDay] })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    book.mutate(
      {
        params: { id },
        body: {
          spotId: spot?.id ?? null,
          menuItemId: spot ? null : itemId,
          day,
          name,
          phone,
          persons: persons ?? 1,
        },
      },
      {
        onSuccess: (b) => {
          toast('done', t('beach.booked'))
          onClose()
          if (b.checkId) navigate(`/pos/pay/${b.checkId}`)
        },
        onError: (e) => toast('error', errorText(e)),
      },
    )
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={spot ? t('beach.book_spot', { name: spot.name }) : t('beach.sell_pass')}
    >
      <form onSubmit={submit} className="grid gap-3">
        <TextField
          label={t('name')}
          value={name}
          required
          autoFocus
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          label={t('phone')}
          type="tel"
          dir="ltr"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <CountField label={t('how_many')} value={persons} onChange={setPersons} />
        {!spot && (
          <ItemPicker
            label={t('beach.pass')}
            hint={t('beach.pass_hint')}
            value={itemId}
            onChange={setItemId}
          />
        )}
        {spot?.priceFils != null && <p className="text-lg font-semibold">{format.money(spot.priceFils)}</p>}
        <Button
          type="submit"
          size="lg"
          busy={book.isPending}
          disabled={!name.trim() || !persons || (!spot && !itemId)}
        >
          {t('beach.book_and_pay')}
        </Button>
      </form>
    </Dialog>
  )
}

function Booking({
  booking,
  spot,
  may,
  onEdit,
  onClose,
}: {
  booking: SpotBooking
  spot: Spot | null
  may: boolean
  onEdit: (spot: Spot) => void
  onClose: () => void
}) {
  const t = useT('segments')
  const toast = useToast()
  const errorText = useErrorText('segments')
  const navigate = useNavigate()
  const set = useAction(hotelApi.setBookingStatus, { refreshes: [hotelApi.beachDay], onDone: onClose })
  const to = (status: 'arrived' | 'cancelled') =>
    set.mutate(
      { params: { id: booking.id }, body: { status } },
      { onError: (e) => toast('error', errorText(e)) },
    )
  return (
    <Dialog open onClose={onClose} title={spot ? `${spot.name} · ${booking.name}` : booking.name}>
      <div className="grid gap-3">
        <p>
          {t('people', { count: booking.persons })}
          {booking.phone && (
            <>
              {' · '}
              <span dir="ltr">{booking.phone}</span>
            </>
          )}
        </p>
        {!booking.paid && booking.checkId && (
          <Button size="lg" onClick={() => navigate(`/pos/pay/${booking.checkId}`)}>
            {t('beach.take_money')}
          </Button>
        )}
        {booking.status === 'booked' && (
          <Button size="lg" variant="secondary" busy={set.isPending} onClick={() => to('arrived')}>
            {t('beach.arrived')}
          </Button>
        )}
        <Button variant="quiet" onClick={() => to('cancelled')}>
          {t('beach.cancel')}
        </Button>
        {spot && may && (
          <Button variant="quiet" onClick={() => onEdit(spot)}>
            {t('beach.edit_spot')}
          </Button>
        )}
      </div>
    </Dialog>
  )
}

function SpotForm({ start, onClose }: { start: Spot | null; onClose: () => void }) {
  const t = useT('segments')
  const toast = useToast()
  const errorText = useErrorText('segments')
  const [id] = useState(() => start?.id ?? newId())
  const [name, setName] = useState(start?.name ?? '')
  const [kind, setKind] = useState(start?.kind === 'pass' ? 'sunbed' : (start?.kind ?? 'sunbed'))
  const [zone, setZone] = useState(start?.zone ?? '')
  const [col, setCol] = useState<number | null>(start?.col ?? 1)
  const [row, setRow] = useState<number | null>(start?.row ?? 1)
  const [itemId, setItemId] = useState(start?.menuItemId ?? '')
  const [active, setActive] = useState(start?.active ?? true)
  const save = useAction(hotelApi.saveSpot, { refreshes: [hotelApi.beachDay], onDone: onClose })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(
      {
        params: { id },
        body: { name, kind, zone, col: col ?? 1, row: row ?? 1, menuItemId: itemId, active },
      },
      { onError: (e) => toast('error', errorText(e)) },
    )
  }
  return (
    <Dialog open onClose={onClose} title={t(start ? 'beach.edit_spot' : 'beach.add_spot')}>
      <form onSubmit={submit} className="grid gap-3">
        <TextField
          label={t('beach.spot_name')}
          hint={t('beach.spot_name_hint')}
          value={name}
          required
          onChange={(e) => setName(e.target.value)}
        />
        <SelectField
          label={t('beach.kind')}
          value={kind}
          onChange={(e) => setKind(e.target.value as 'sunbed')}
          options={SPOT_KINDS.filter((k) => k !== 'pass').map((k) => ({
            value: k,
            label: t(`beach.kind.${k}`),
          }))}
        />
        <div className="grid grid-cols-2 gap-3">
          <CountField label={t('beach.column')} value={col} onChange={setCol} />
          <CountField label={t('beach.row')} value={row} onChange={setRow} />
        </div>
        <TextField label={t('beach.zone')} value={zone} onChange={(e) => setZone(e.target.value)} />
        <ItemPicker
          label={t('beach.price_item')}
          hint={t('beach.pass_hint')}
          value={itemId}
          onChange={setItemId}
        />
        <CheckboxField label={t('in_use')} checked={active} onChange={setActive} />
        <Button type="submit" busy={save.isPending} disabled={!name.trim() || !itemId || !col || !row}>
          {t('common:save')}
        </Button>
      </form>
    </Dialog>
  )
}

function OnlineSettings() {
  const t = useT('segments')
  const toast = useToast()
  const errorText = useErrorText('segments')
  const page = useApi(hotelApi.beachPage, { live: ['segments'] })
  const save = useAction(hotelApi.saveBeachPage, {
    refreshes: [hotelApi.beachPage],
    onDone: () => toast('done', t('common:saved')),
  })
  const onError = (e: unknown) => toast('error', errorText(e))
  return (
    <Card title={t('online.settings')} className="mt-6 lg:max-w-2xl">
      <QueryView query={page}>
        {(p) => (
          <div className="grid gap-3">
            <Toggle
              label={t('online.on')}
              hint={t(p.payable ? 'online.on_hint' : 'online.needs_payments')}
              checked={p.online}
              // Until what was last saved is back, a second change would write over it.
              disabled={save.isPending || page.isFetching || (!p.payable && !p.online)}
              onChange={(online) =>
                save.mutate({ body: { online, passItemIds: p.passItemIds } }, { onError })
              }
            />
            <ItemPicker
              label={t('online.add_pass')}
              value=""
              onChange={(id) =>
                id &&
                save.mutate(
                  { body: { online: p.online, passItemIds: [...new Set([...p.passItemIds, id])] } },
                  { onError },
                )
              }
            />
            {p.passItemIds.length > 0 && (
              <Button
                size="sm"
                variant="quiet"
                onClick={() => save.mutate({ body: { online: p.online, passItemIds: [] } }, { onError })}
              >
                {t('online.clear_passes', { count: p.passItemIds.length })}
              </Button>
            )}
            {p.online && (
              <p>
                {t('online.link')}{' '}
                <a
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                  dir="ltr"
                  className="break-all text-brand underline"
                >
                  {p.url}
                </a>
              </p>
            )}
          </div>
        )}
      </QueryView>
    </Card>
  )
}
