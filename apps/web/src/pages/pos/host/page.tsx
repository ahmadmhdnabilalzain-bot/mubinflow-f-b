import {
  type FloorTable,
  floorApi,
  type HostDay,
  type Reservation,
  reservationsApi,
} from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import {
  ArrowLeft,
  Cake,
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  Languages,
  Plus,
  StickyNote,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Can, useSession } from '@/entities/session'
import { CallEntry } from '@/features/inbox/call-entry'
import { BookingDialog, CAN_OVERBOOK } from '@/features/reservations/booking-dialog'
import { clock, isLate, LIVE, nextAction, StatusBadge, shownName } from '@/features/reservations/common'
import { ReservationDialog } from '@/features/reservations/reservation-dialog'
import { type Move, Timeline } from '@/features/reservations/timeline'
import { WalkInDialog } from '@/features/reservations/walk-in-dialog'
import { ApiError, useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  LinkButton,
  QueryView,
  ScreenBody,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { FloorPlan } from '@/widgets/floor-plan'

const VIEWS = ['list', 'timeline', 'floor'] as const
type View = (typeof VIEWS)[number]
const refreshes = [reservationsApi.day, reservationsApi.availability, reservationsApi.waitQuote]

export default function HostPage() {
  const t = useT('reservations')
  const format = useFormat()
  const { lang, setLang } = useI18n()
  const { can } = useSession()
  // A notice opens the day it is about.
  const [search] = useSearchParams()
  const [date, setDate] = useState<string | undefined>(search.get('date') ?? undefined)
  const [view, setView] = useState<View>('list')
  const [opened, setOpened] = useState<string | null>(null)
  const [adding, setAdding] = useState<'booking' | 'walk_in' | null>(null)
  const day = useApi(reservationsApi.day, { query: date ? { date } : {}, live: LIVE, keepPrevious: true })
  const tables = useApi(floorApi.listTables, { live: ['floor'] })
  const data = day.data
  const chosen = data?.reservations.find((r) => r.id === opened)
  const manage = can('reservations.manage')
  const coming = data?.reservations.filter((r) => ['booked', 'arrived', 'seated'].includes(r.status)) ?? []
  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2">
        <Link to="/" aria-label={t('home')} className="grid size-14 place-items-center rounded-control">
          <ArrowLeft className="size-6 rtl:-scale-x-100" aria-hidden />
        </Link>
        <h1 className="text-xl font-semibold">{t('title')}</h1>
        {data && (
          <div className="flex items-center gap-1">
            <IconButton label={t('day_before')} size="lg" onClick={() => setDate(addDays(data.date, -1))}>
              <ChevronLeft className="size-6 rtl:-scale-x-100" aria-hidden />
            </IconButton>
            <input
              type="date"
              aria-label={t('date')}
              value={data.date}
              onChange={(e) => setDate(e.target.value || undefined)}
              className="h-14 rounded-control border border-line bg-surface px-2 font-medium"
            />
            <IconButton label={t('day_after')} size="lg" onClick={() => setDate(addDays(data.date, 1))}>
              <ChevronRight className="size-6 rtl:-scale-x-100" aria-hidden />
            </IconButton>
            {data.date !== data.today && (
              <Button variant="secondary" size="lg" onClick={() => setDate(undefined)}>
                {t('today')}
              </Button>
            )}
          </div>
        )}
        <span className="me-auto text-ink-soft">
          {t('day_total', {
            bookings: coming.length,
            covers: format.number(coming.reduce((sum, r) => sum + r.partySize, 0)),
          })}
        </span>
        <IconButton
          label={t('common:language')}
          size="lg"
          onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
        >
          <Languages className="size-6" aria-hidden />
        </IconButton>
        <Can permission="inbox.calls">
          <CallEntry compact />
        </Can>
        {manage && (
          <>
            <Button
              variant="secondary"
              size="lg"
              icon={<DoorOpen className="size-5" aria-hidden />}
              onClick={() => setAdding('walk_in')}
            >
              {t('walk_in')}
            </Button>
            <Button
              size="lg"
              icon={<Plus className="size-5" aria-hidden />}
              onClick={() => setAdding('booking')}
            >
              {t('new_booking')}
            </Button>
          </>
        )}
      </header>
      <div className="flex gap-1 border-b border-line bg-surface px-3">
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => setView(v)}
            className={cx(
              'min-h-14 border-b-2 px-5 font-medium',
              view === v ? 'border-brand text-ink' : 'border-transparent text-ink-soft',
            )}
          >
            {t(`view.${v}`)}
          </button>
        ))}
      </div>
      <ScreenBody className="p-3">
        <QueryView query={day}>
          {(loaded) => (
            <Day
              day={loaded}
              view={view}
              tables={tables.data ?? []}
              manage={manage}
              onOpen={(r) => setOpened(r.id)}
              onNew={() => setAdding('booking')}
            />
          )}
        </QueryView>
      </ScreenBody>
      {chosen && data && (
        <ReservationDialog
          key={chosen.id}
          reservation={chosen}
          late={isLate(chosen, data.now, data.graceMinutes)}
          onClose={() => setOpened(null)}
        />
      )}
      {adding === 'booking' && data && <BookingDialog date={data.date} onClose={() => setAdding(null)} />}
      {adding === 'walk_in' && (
        <WalkInDialog occupied={data?.occupied.map((o) => o.tableId) ?? []} onClose={() => setAdding(null)} />
      )}
    </div>
  )
}

function Day({
  day,
  view,
  tables,
  manage,
  onOpen,
  onNew,
}: {
  day: HostDay
  view: View
  tables: FloorTable[]
  manage: boolean
  onOpen: (r: Reservation) => void
  onNew: () => void
}) {
  const t = useT('reservations')
  const waiting = day.reservations.filter((r) => r.status === 'waiting' || r.status === 'ready')
  const rest = day.reservations.filter((r) => r.status !== 'waiting' && r.status !== 'ready')
  if (tables.length === 0) {
    return (
      <EmptyState
        title={t('no_tables')}
        body={t('no_tables_body')}
        action={
          <Can permission="floor.manage">
            <LinkButton to="/floor" size="lg">
              {t('set_up_tables')}
            </LinkButton>
          </Can>
        }
      />
    )
  }
  const list = (items: Reservation[]) => (
    <ul className="grid gap-2">
      {items.map((r) => (
        <Row key={r.id} reservation={r} day={day} tables={tables} manage={manage} onOpen={onOpen} />
      ))}
    </ul>
  )
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_22rem]">
      <div className="min-w-0">
        {view === 'timeline' ? (
          <Draggable day={day} tables={tables} onOpen={onOpen} />
        ) : view === 'floor' ? (
          <FloorView day={day} onOpen={onOpen} />
        ) : rest.length === 0 ? (
          <EmptyState
            title={t('empty')}
            body={t('empty_body')}
            action={
              manage && (
                <Button size="lg" onClick={onNew}>
                  {t('new_booking')}
                </Button>
              )
            }
          />
        ) : (
          list(rest)
        )}
      </div>
      <section aria-labelledby="waitlist" className="grid gap-2">
        <h2 id="waitlist" className="font-semibold">
          {t('waitlist', { count: waiting.length })}
        </h2>
        {waiting.length === 0 ? <p className="text-ink-soft">{t('waitlist_empty')}</p> : list(waiting)}
      </section>
    </div>
  )
}

function Row({
  reservation: r,
  day,
  tables,
  manage,
  onOpen,
}: {
  reservation: Reservation
  day: HostDay
  tables: FloorTable[]
  manage: boolean
  onOpen: (r: Reservation) => void
}) {
  const t = useT('reservations')
  const { lang } = useI18n()
  const errorText = useErrorText('reservations')
  const toast = useToast()
  const act = useAction(reservationsApi.setStatus, { refreshes })
  const names = r.tableIds.map((id) => tables.find((x) => x.id === id)?.name).filter(Boolean)
  const next = nextAction(r)
  const format = useFormat()
  const [otherDay, setOtherDay] = useState(false)
  const step = (anyway?: boolean) => {
    if (!next) return
    act.mutate(
      { params: { id: r.id }, body: { action: next, ...(anyway ? { anyway } : {}) } },
      {
        onSuccess: () => setOtherDay(false),
        onError: (error) => {
          if (error instanceof ApiError && error.code === 'not_today') setOtherDay(true)
          else toast('error', errorText(error))
        },
      },
    )
  }
  const over = ['left', 'cancelled', 'no_show'].includes(r.status)
  const waiting = r.status === 'waiting' || r.status === 'ready'
  const waited = Math.max(0, Math.round((Date.parse(day.now) - Date.parse(r.createdAt)) / 60_000))
  return (
    <li
      data-reservation={r.name}
      className={cx(
        'flex items-stretch gap-2 rounded-card border border-line bg-surface p-2',
        over && 'opacity-70',
      )}
    >
      <button
        type="button"
        onClick={() => onOpen(r)}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 text-start"
      >
        <span className="w-14 shrink-0 text-lg font-semibold num">{clock(waiting ? r.createdAt : r.at)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-lg font-medium">
            <bdi>{shownName(r, t('source.walk_in'))}</bdi>
          </span>
          {r.allergies.length > 0 && (
            <span className="block font-semibold text-danger">
              {t('allergies_of', {
                list: r.allergies.map((a) => t(`ordering:allergen.${a}`)).join(t('list_comma')),
              })}
            </span>
          )}
          <span className="flex flex-wrap items-center gap-x-2 text-sm text-ink-soft">
            <span>{t('guests', { count: r.partySize })}</span>
            {r.channelName && <bdi>{r.channelName}</bdi>}
            {names.length > 0 && (
              <span>{t('table_names', { names: names.join(lang === 'ar' ? '، ' : ', ') })}</span>
            )}
            {names.length === 0 && r.status === 'booked' && (
              <span className="text-warn">{t('no_table')}</span>
            )}
            {waiting && <span>{t('waited', { count: waited })}</span>}
            {r.occasion && <Cake className="size-4" role="img" aria-label={t(`occasion.${r.occasion}`)} />}
            {r.notes && <StickyNote className="size-4" role="img" aria-label={r.notes} />}
            <StatusBadge reservation={r} late={isLate(r, day.now, day.graceMinutes)} />
            {r.blocked && <Badge tone="danger">{t('blocked')}</Badge>}
          </span>
        </span>
      </button>
      {manage && next && (
        <Button
          size="lg"
          variant={next === 'finish' ? 'secondary' : 'primary'}
          busy={act.isPending}
          onClick={() => step()}
        >
          {t(`action.${next}`)}
        </Button>
      )}
      <ConfirmDialog
        open={otherDay}
        onClose={() => setOtherDay(false)}
        onConfirm={() => step(true)}
        title={t('other_day.title')}
        body={t('other_day.body', { date: format.date(r.at) })}
        action={t('other_day.yes')}
        busy={act.isPending}
      />
    </li>
  )
}

/** The timeline with its moves sent to the server. A refused move can be forced by a manager. */
function Draggable({
  day,
  tables,
  onOpen,
}: {
  day: HostDay
  tables: FloorTable[]
  onOpen: (r: Reservation) => void
}) {
  const t = useT('reservations')
  const errorText = useErrorText('reservations')
  const toast = useToast()
  const [refused, setRefused] = useState<{ id: string; change: object; why: string } | null>(null)
  const change = useAction(reservationsApi.change, { refreshes })
  const force = useAction(reservationsApi.overbook, { refreshes, onDone: () => setRefused(null) })
  const move = ({ reservation, at, tableId }: Move) => {
    const body = { ...(at ? { time: clock(at) } : {}), ...(tableId ? { tableIds: [tableId] } : {}) }
    change.mutate(
      { params: { id: reservation.id }, body },
      {
        onSuccess: () => toast('done', t('moved')),
        onError: (error) => {
          if (CAN_OVERBOOK.includes(error.code)) {
            setRefused({ id: reservation.id, change: body, why: errorText(error) })
          } else toast('error', errorText(error))
        },
      },
    )
  }
  return (
    <>
      <p className="mb-2 text-sm text-ink-soft">{t('drag_help')}</p>
      <Timeline day={day} tables={tables} onOpen={onOpen} onMove={move} />
      <ConfirmDialog
        open={refused !== null}
        onClose={() => setRefused(null)}
        onConfirm={() =>
          refused &&
          force.mutate(
            { body: { reservationId: refused.id, change: refused.change } },
            { onError: (error) => toast('error', errorText(error)) },
          )
        }
        title={t('move_anyway_title')}
        body={refused?.why ?? ''}
        action={t('move_anyway')}
        busy={force.isPending}
      />
    </>
  )
}

/** The room as it is now: who sits where, and who is coming soon. */
function FloorView({ day, onOpen }: { day: HostDay; onOpen: (r: Reservation) => void }) {
  const t = useT('reservations')
  const localName = useLocalName()
  const plan = useApi(floorApi.getPlan, { live: ['floor'] })
  const now = Date.parse(day.now)
  const soon = (tableId: string) =>
    day.reservations.find(
      (r) =>
        (r.status === 'booked' || r.status === 'arrived' || r.status === 'ready') &&
        r.tableIds.includes(tableId) &&
        Date.parse(r.at) < now + 2 * 3_600_000,
    )
  const partyAt = (tableId: string) => day.occupied.find((o) => o.tableId === tableId)
  return (
    <div className="grid gap-4">
      <QueryView query={plan}>
        {(data) => (
          <>
            {data.areas.map((area) => (
              <section key={area.id} className="grid gap-2">
                <h2 className="font-semibold">{localName(area)}</h2>
                <FloorPlan
                  label={localName(area)}
                  tables={data.tables.filter((x) => x.areaId === area.id)}
                  onSelect={(table) => {
                    const id = partyAt(table.id)?.reservationId
                    const r = day.reservations.find((x) => x.id === id) ?? soon(table.id)
                    if (r) onOpen(r)
                  }}
                  decorate={(table) => {
                    const taken = partyAt(table.id)
                    if (taken) {
                      const time = clock(taken.freeAt)
                      return { tone: 'brand', badge: time, description: t('free_at', { time }) }
                    }
                    const next = soon(table.id)
                    if (next) {
                      const time = clock(next.at)
                      return { tone: 'warn', badge: time, description: t('booked_at', { time }) }
                    }
                    return { tone: 'neutral', description: t('free') }
                  }}
                />
              </section>
            ))}
          </>
        )}
      </QueryView>
      <p className="text-sm text-ink-soft">{t('floor_legend')}</p>
    </div>
  )
}
