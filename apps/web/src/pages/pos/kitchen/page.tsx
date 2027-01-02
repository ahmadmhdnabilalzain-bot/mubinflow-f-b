import { orderingApi, type Ticket, type TicketLine } from '@mubinflow/contracts'
import { Undo2, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useHasFeature } from '@/entities/account'
import { useNow, useQtyText } from '@/entities/order'
import { useSession } from '@/entities/session'
import { OilDueBar } from '@/features/compliance/fryer-oil'
import { Arrivals } from '@/features/ordering/arrivals.tsx'
import { chime } from '@/features/ordering/chime.ts'
import { Chip } from '@/features/ordering/choice-chip.tsx'
import { KitchenIftarBar } from '@/features/ordering/iftar.tsx'
import { PackDialog } from '@/features/ordering/pack-dialog.tsx'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { RecipeDialog } from '@/features/ordering/recipe-dialog.tsx'
import { ReturnForm } from '@/features/ordering/return-form.tsx'
import { TicketCard } from '@/features/ordering/ticket-card.tsx'
import { SubstituteBanner } from '@/features/stock/substitute-banner'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import {
  Button,
  Dialog,
  EmptyState,
  LinkButton,
  QueryView,
  ScreenBody,
  useErrorText,
  useToast,
} from '@/shared/ui'

const STATION_KEY = 'mf.kitchen.station'
const SOUND_KEY = 'mf.kitchen.sound'

export default function KitchenPage() {
  const t = useT('ordering')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const now = useNow()
  const { can } = useSession()
  const hasFeature = useHasFeature()
  const [station, setStation] = useState(() => localStorage.getItem(STATION_KEY) ?? '')
  const [sound, setSound] = useState(() => localStorage.getItem(SOUND_KEY) === 'on')
  const [view, setView] = useState<'done' | 'all_day' | null>(null)
  const [recipe, setRecipe] = useState<{ ticketId: string; lineId: string } | null>(null)
  const [packing, setPacking] = useState<string | null>(null)
  const [returned, setReturned] = useState<TicketLine | null>(null)
  const board = useApi(orderingApi.kitchen, {
    query: station ? { stationId: station } : {},
    live: ['ordering'],
    keepPrevious: true,
  })
  const refreshes = [orderingApi.kitchen]
  const onError = (e: unknown) => toast('error', errorText(e))
  const bump = useAction(orderingApi.bumpTicket, { refreshes })
  const line = useAction(orderingApi.bumpLine, { refreshes })
  const recall = useAction(orderingApi.recallTicket, { refreshes, onDone: () => setView(null) })
  const bumpTicket = (ticket: Ticket) =>
    bump.mutate(
      {
        params: { id: ticket.id },
        body: {
          from: ticket.state,
          ...(ticket.unseenAllergies.length ? { sawAllergies: ticket.allergies } : {}),
        },
      },
      { onError },
    )
  const recallTicket = (id: string) => recall.mutate({ params: { id } }, { onError })

  const tickets = board.data?.tickets ?? []
  const done = board.data?.done ?? []

  // A sound for every ticket that was not there before, and for an allergy told on one that was.
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!board.data || board.isPlaceholderData) return
    const fresh = board.data.tickets.flatMap((ticket) => [
      ...(ticket.state === 'new' ? [ticket.id] : []),
      ...ticket.unseenAllergies.map((allergen) => `${ticket.id}:${allergen}`),
    ])
    if (sound && seen.current && fresh.some((id) => !seen.current?.has(id))) chime()
    seen.current = new Set(fresh)
  }, [board.data, board.isPlaceholderData, sound])

  // Number keys, for kitchens with a bump bar: 1 to 9 move a ticket on, 0 brings back the last one.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || view) return
      if (e.key === '0') {
        const last = done[0]
        if (last) recallTicket(last.id)
        return
      }
      const ticket = tickets[Number(e.key) - 1]
      if (ticket && ticket.state !== 'held') bumpTicket(ticket)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const choose = (id: string) => {
    setStation(id)
    seen.current = null
    if (id) localStorage.setItem(STATION_KEY, id)
    else localStorage.removeItem(STATION_KEY)
  }
  const toggleSound = () => {
    if (!sound) chime()
    setSound(!sound)
    localStorage.setItem(SOUND_KEY, sound ? 'off' : 'on')
  }
  const stations = board.data?.stations ?? []
  const cardFor = recipe ? tickets.find((ticket) => ticket.id === recipe.ticketId) : undefined

  return (
    <div data-theme="night" className="flex h-full flex-col bg-canvas text-ink">
      <Arrivals
        items={
          board.data && !board.isPlaceholderData
            ? board.data.tickets
                .filter((ticket) => ticket.state === 'new')
                .map((ticket) => ({
                  id: ticket.id,
                  name: ticket.tableNames.join(' + ') || `#${ticket.orderNumber}`,
                }))
            : undefined
        }
        say={(names) => t('arrivals.ticket', { names })}
      />
      <PosHeader title={t('kds.title')}>
        <Button
          size="lg"
          variant="secondary"
          aria-pressed={sound}
          onClick={toggleSound}
          icon={
            sound ? <Volume2 className="size-5" aria-hidden /> : <VolumeX className="size-5" aria-hidden />
          }
        >
          <span className="hidden sm:inline">{sound ? t('kds.sound_on') : t('kds.sound_off')}</span>
          <span className="sr-only sm:hidden">{sound ? t('kds.sound_on') : t('kds.sound_off')}</span>
        </Button>
        {can('stock.waste') && hasFeature('stock') && (
          <LinkButton to="/pos/prep-plan" size="lg" variant="secondary">
            {t('purchasing:prep.nav')}
          </LinkButton>
        )}
        <Button size="lg" variant="secondary" onClick={() => setView('all_day')}>
          {t('kds.all_day')}
        </Button>
        <Button
          size="lg"
          variant="secondary"
          onClick={() => setView('done')}
          icon={<Undo2 className="size-5 rtl:-scale-x-100" aria-hidden />}
        >
          {t('kds.done')}
        </Button>
      </PosHeader>
      <KitchenIftarBar />
      <OilDueBar />
      <SubstituteBanner />
      {stations.length > 1 && (
        <fieldset className="flex min-w-0 gap-2 overflow-x-auto p-2">
          <legend className="sr-only">{t('kds.station')}</legend>
          <Chip on={!station} onClick={() => choose('')}>
            {t('kds.expeditor')}
          </Chip>
          {stations.map((s) => (
            <Chip key={s.id} on={station === s.id} onClick={() => choose(s.id)}>
              {localName(s)}
            </Chip>
          ))}
        </fieldset>
      )}
      {!station && (board.data?.toHandOut.length ?? 0) > 0 && (
        <HandOut
          tickets={board.data?.toHandOut ?? []}
          onDone={(ticket) => (ticket.toPack ? setPacking(ticket.orderId) : bumpTicket(ticket))}
        />
      )}
      <ScreenBody className="p-3">
        <QueryView query={board}>
          {() =>
            tickets.length === 0 ? (
              <EmptyState title={t('kds.empty')} body={t('kds.empty_hint')} />
            ) : (
              <div className="grid items-start gap-3 sm:grid-cols-[repeat(auto-fill,minmax(18rem,1fr))]">
                {tickets.map((ticket, i) => (
                  <TicketCard
                    key={ticket.id}
                    ticket={ticket}
                    now={now}
                    keyNumber={i < 9 ? i + 1 : null}
                    showStation={!station}
                    onBump={() => bumpTicket(ticket)}
                    onLine={(id, ready) => line.mutate({ params: { id }, body: { ready } }, { onError })}
                    onRecipe={
                      board.data?.recipeCards
                        ? (lineId) => setRecipe({ ticketId: ticket.id, lineId })
                        : undefined
                    }
                  />
                ))}
              </div>
            )
          }
        </QueryView>
      </ScreenBody>
      {cardFor && recipe && (
        <RecipeDialog ticket={cardFor} lineId={recipe.lineId} onClose={() => setRecipe(null)} />
      )}
      {packing && <PackDialog orderId={packing} onClose={() => setPacking(null)} />}
      {view === 'done' && (
        <DoneDialog
          done={done}
          onRecall={recallTicket}
          onReturn={(line) => {
            setView(null)
            setReturned(line)
          }}
          onClose={() => setView(null)}
        />
      )}
      {returned && (
        <Dialog open onClose={() => setReturned(null)} title={`${t('back.title')}: ${localName(returned)}`}>
          <ReturnForm
            lineId={returned.lineId}
            portions={returned.soldBy === 'portion' ? Math.round(returned.qty / 1000) : 1}
            onDone={() => setReturned(null)}
          />
        </Dialog>
      )}
      {view === 'all_day' && <AllDayDialog rows={board.data?.allDay ?? []} onClose={() => setView(null)} />}
    </div>
  )
}

/** For the person at the pass: what is ready to go out, and to whom. */
function HandOut({ tickets, onDone }: { tickets: readonly Ticket[]; onDone: (ticket: Ticket) => void }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const qtyText = useQtyText()
  return (
    <section aria-label={t('kds.hand_out')} className="border-b border-line bg-sunken p-2">
      <ul className="flex gap-2 overflow-x-auto">
        {tickets.map((ticket) => {
          const where = ticket.tableNames.join(' + ') || `#${ticket.orderNumber}`
          return (
            <li key={ticket.id} className="shrink-0">
              <Button size="lg" variant="secondary" onClick={() => onDone(ticket)}>
                <span className="text-xl font-semibold">{where}</span>
                {ticket.toPack && <span className="font-semibold">{t('pack.check')}</span>}
                <span className="text-sm text-ink-soft">
                  {ticket.lines.map((l) => `${qtyText(l)} ${localName(l)}`).join(t('list_comma'))}
                </span>
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function DoneDialog({
  done,
  onRecall,
  onReturn,
  onClose,
}: {
  done: readonly Ticket[]
  onRecall: (id: string) => void
  onReturn: (line: TicketLine) => void
  onClose: () => void
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const qtyText = useQtyText()
  return (
    <Dialog open onClose={onClose} title={t('kds.done')}>
      {done.length === 0 && <p className="text-ink-soft">{t('kds.nothing_done')}</p>}
      <ul className="divide-y divide-line">
        {done.map((ticket) => (
          <li key={ticket.id} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                #{ticket.orderNumber} {ticket.tableNames.join(' + ')}
              </p>
              <ul className="text-ink-soft">
                {ticket.lines.map((l) => (
                  <li key={l.id} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">
                      {qtyText(l)} {localName(l)}
                    </span>
                    {!l.cancelled && (
                      <button
                        type="button"
                        onClick={() => onReturn(l)}
                        aria-label={t('back.of', { name: localName(l) })}
                        className="grid size-14 shrink-0 place-items-center"
                      >
                        <Undo2 className="size-6" aria-hidden />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <Button size="lg" variant="secondary" onClick={() => onRecall(ticket.id)}>
              {t('kds.recall')}
            </Button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}

function AllDayDialog({
  rows,
  onClose,
}: {
  rows: readonly { name: string; nameAr: string | null; qty: number }[]
  onClose: () => void
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  return (
    <Dialog open onClose={onClose} title={t('kds.all_day')}>
      {rows.length === 0 && <p className="text-ink-soft">{t('kds.empty')}</p>}
      <ul className="divide-y divide-line text-xl">
        {rows.map((row) => (
          <li key={row.name} className="flex justify-between gap-3 py-2">
            <span>{localName(row)}</span>
            <span className="font-semibold num">{row.qty / 1000}</span>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
