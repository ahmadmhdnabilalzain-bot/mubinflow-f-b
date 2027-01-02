import { type CloakTicket, nightlifeApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { renderSVG } from 'uqr'
import { NightHeader } from '@/features/nightlife/night-header.tsx'
import { useSettled } from '@/features/nightlife/use-settled.ts'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  QueryView,
  ScreenBody,
  Tabs,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function CloakroomPage() {
  const t = useT('nightlife')
  const [tab, setTab] = useState('coats')
  return (
    <div className="flex h-full flex-col">
      <NightHeader title={t('cloak.title')} />
      <ScreenBody className="p-3 sm:p-4">
        <div className="mx-auto max-w-3xl">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'coats', label: t('cloak.tab'), content: <Coats /> },
              { key: 'lost', label: t('lost.tab'), content: <Lost /> },
              { key: 'bottles', label: t('bottle.tab'), content: <Bottles /> },
            ]}
          />
        </div>
      </ScreenBody>
    </div>
  )
}

function useFailed() {
  const errorText = useErrorText('nightlife')
  const toast = useToast()
  return { onError: (e: unknown) => toast('error', errorText(e)) }
}

const CARD =
  'flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-3'

/** By number, wristband, hook, or the guest's code read by a scanner, which types the address of their page. */
function matches(c: CloakTicket, search: string): boolean {
  const wanted = search.trim().toLowerCase()
  if (!wanted) return true
  if (wanted.includes('/coat/')) return wanted.includes(c.id)
  return [String(c.number), c.wristband, c.place].some((x) => x?.toLowerCase() === wanted)
}

/** The guest photographs this with their own phone: their ticket, without paper. */
function TicketCode({ ticket, onClose }: { ticket: CloakTicket; onClose: () => void }) {
  const t = useT('nightlife')
  return (
    <Dialog open onClose={onClose} size="sm" title={t('cloak.number', { number: ticket.number })}>
      <div className="grid justify-items-center gap-3 text-center">
        <img
          className="size-56 rounded-card border border-line bg-white p-2"
          alt={t('cloak.code')}
          src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(ticket.url))}`}
        />
        <p className="text-ink-soft">{t('cloak.scan')}</p>
        <a
          className="break-all text-sm text-brand underline"
          href={ticket.url}
          target="_blank"
          rel="noreferrer"
          dir="ltr"
        >
          {ticket.url}
        </a>
      </div>
    </Dialog>
  )
}

function Coats() {
  const t = useT('nightlife')
  const format = useFormat()
  const failed = useFailed()
  const list = useApi(nightlifeApi.cloak, { live: ['nightlife'] })
  const [items, setItems] = useState('1')
  const [note, setNote] = useState('')
  const [wristband, setWristband] = useState('')
  const [place, setPlace] = useState('')
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState<CloakTicket | null>(null)
  const REFRESH = [nightlifeApi.cloak]
  // The form clears itself when answered: a second press would give a second ticket.
  const [settled, settle] = useSettled()
  const take = useAction(nightlifeApi.takeCoat, {
    refreshes: REFRESH,
    once: true,
    onDone: () => {
      settle()
      setItems('1')
      setNote('')
      setWristband('')
      setPlace('')
    },
  })
  const back = useAction(nightlifeApi.returnCoat, { refreshes: REFRESH })
  return (
    <div className="grid gap-3">
      <div
        className="grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-3"
        inert={settled}
      >
        <TextField
          label={t('cloak.items')}
          value={items}
          dir="ltr"
          inputMode="numeric"
          onChange={(e) => setItems(e.target.value.replace(/\D/g, ''))}
        />
        <TextField
          label={t('door.wristband')}
          value={wristband}
          dir="ltr"
          onChange={(e) => setWristband(e.target.value)}
        />
        <TextField label={t('cloak.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        <TextField label={t('cloak.place')} value={place} onChange={(e) => setPlace(e.target.value)} />
        <Button
          size="lg"
          className="sm:col-span-3"
          disabled={!Number(items)}
          busy={take.isPending}
          onClick={() =>
            take.mutate(
              { body: { items: Number(items), note, wristband: wristband || null, place: place || null } },
              failed,
            )
          }
        >
          {t('cloak.take')}
        </Button>
      </div>
      {take.data && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-brand-soft p-4">
          <p role="status" className="text-3xl font-semibold">
            {t('cloak.number', { number: take.data.number })}
          </p>
          <Button size="lg" variant="secondary" onClick={() => setShown(take.data)}>
            {t('cloak.code')}
          </Button>
        </div>
      )}
      <TextField
        label={t('cloak.find')}
        value={search}
        dir="ltr"
        onChange={(e) => setSearch(e.target.value)}
      />
      {shown && <TicketCode ticket={shown} onClose={() => setShown(null)} />}
      <QueryView query={list}>
        {(every) => {
          const all = every.filter((c) => matches(c, search))
          return all.length === 0 ? (
            <EmptyState title={t(every.length === 0 ? 'cloak.empty' : 'cloak.not_found')} />
          ) : (
            <ul className="grid gap-2">
              {all.map((c) => (
                <li key={c.id} className={CARD}>
                  <div>
                    <p className="font-semibold">{t('cloak.number', { number: c.number })}</p>
                    <p className="text-sm text-ink-soft">
                      {t('cloak.items')}: {c.items}
                      {c.wristband ? ` · ${c.wristband}` : ''}
                      {c.place ? ` · ${c.place}` : ''}
                      {c.note ? ` · ${c.note}` : ''} · {format.time(c.outAt)}
                    </p>
                  </div>
                  {c.returnedAt ? (
                    <Badge>{t('cloak.returned')}</Badge>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button size="lg" variant="quiet" onClick={() => setShown(c)}>
                        {t('cloak.code')}
                      </Button>
                      <Button
                        size="lg"
                        variant="secondary"
                        onClick={() => back.mutate({ params: { id: c.id } }, failed)}
                      >
                        {t('cloak.hand_back')}
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }}
      </QueryView>
    </div>
  )
}

function Lost() {
  const t = useT('nightlife')
  const format = useFormat()
  const failed = useFailed()
  const list = useApi(nightlifeApi.lost, { live: ['nightlife'] })
  const REFRESH = [nightlifeApi.lost]
  const [what, setWhat] = useState('')
  const [where, setWhere] = useState('')
  const [returning, setReturning] = useState<string | null>(null)
  const [who, setWho] = useState('')
  const add = useAction(nightlifeApi.found, {
    refreshes: REFRESH,
    once: true,
    onDone: () => {
      setWhat('')
      setWhere('')
    },
  })
  const close = useAction(nightlifeApi.closeLost, { refreshes: REFRESH, onDone: () => setReturning(null) })
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-2">
        <TextField label={t('lost.what')} value={what} onChange={(e) => setWhat(e.target.value)} />
        <TextField label={t('lost.where')} value={where} onChange={(e) => setWhere(e.target.value)} />
        <Button
          size="lg"
          className="sm:col-span-2"
          disabled={!what.trim()}
          onClick={() => add.mutate({ body: { description: what, place: where } }, failed)}
        >
          {t('lost.add')}
        </Button>
      </div>
      <QueryView query={list}>
        {(all) =>
          all.length === 0 ? (
            <EmptyState title={t('lost.empty')} />
          ) : (
            <ul className="grid gap-2">
              {all.map((i) => (
                <li key={i.id} className={CARD}>
                  <div>
                    <p className="font-semibold">{i.description}</p>
                    <p className="text-sm text-ink-soft">
                      {i.place ? `${i.place} · ` : ''}
                      {format.dateTime(i.foundAt)}
                      {i.claimedBy ? ` · ${i.claimedBy}` : ''}
                    </p>
                  </div>
                  {i.state === 'held' ? (
                    <div className="flex flex-wrap gap-2">
                      <Button size="lg" variant="secondary" onClick={() => setReturning(i.id)}>
                        {t('lost.give')}
                      </Button>
                      <Button
                        size="lg"
                        variant="quiet"
                        onClick={() =>
                          close.mutate({ params: { id: i.id }, body: { state: 'discarded' } }, failed)
                        }
                      >
                        {t('lost.discard')}
                      </Button>
                    </div>
                  ) : (
                    <Badge>{t(`lost.state.${i.state}`)}</Badge>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
      {returning && (
        <Dialog
          open
          onClose={() => setReturning(null)}
          title={t('lost.give')}
          footer={
            <Button
              size="lg"
              onClick={() =>
                close.mutate(
                  { params: { id: returning }, body: { state: 'returned', claimedBy: who } },
                  failed,
                )
              }
            >
              {t('lost.give')}
            </Button>
          }
        >
          <TextField label={t('lost.to')} value={who} autoFocus onChange={(e) => setWho(e.target.value)} />
        </Dialog>
      )}
    </div>
  )
}

function Bottles() {
  const t = useT('nightlife')
  const format = useFormat()
  const failed = useFailed()
  const list = useApi(nightlifeApi.bottles, { live: ['nightlife'] })
  const REFRESH = [nightlifeApi.bottles]
  const empty = { guestName: '', phone: '', itemName: '', level: '50', place: '' }
  const [form, setForm] = useState(empty)
  const set = (change: Partial<typeof empty>) => setForm((f) => ({ ...f, ...change }))
  const keep = useAction(nightlifeApi.storeBottle, {
    refreshes: REFRESH,
    once: true,
    onDone: () => setForm(empty),
  })
  const close = useAction(nightlifeApi.closeBottle, { refreshes: REFRESH })
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-2">
        <TextField
          label={t('bottle.guest')}
          value={form.guestName}
          onChange={(e) => set({ guestName: e.target.value })}
        />
        <TextField
          label={t('bottle.phone')}
          value={form.phone}
          dir="ltr"
          onChange={(e) => set({ phone: e.target.value })}
        />
        <TextField
          label={t('bottle.item')}
          value={form.itemName}
          onChange={(e) => set({ itemName: e.target.value })}
        />
        <TextField
          label={t('bottle.level')}
          value={form.level}
          dir="ltr"
          inputMode="numeric"
          onChange={(e) => set({ level: e.target.value.replace(/\D/g, '') })}
        />
        <TextField
          label={t('bottle.place')}
          value={form.place}
          onChange={(e) => set({ place: e.target.value })}
        />
        <Button
          size="lg"
          className="sm:col-span-2"
          disabled={!form.guestName.trim() || !form.itemName.trim() || !Number(form.level)}
          onClick={() =>
            keep.mutate(
              {
                body: {
                  guestName: form.guestName,
                  phone: form.phone,
                  itemName: form.itemName,
                  levelPct: Number(form.level),
                  place: form.place,
                },
              },
              failed,
            )
          }
        >
          {t('bottle.keep')}
        </Button>
      </div>
      <QueryView query={list}>
        {(all) =>
          all.length === 0 ? (
            <EmptyState title={t('bottle.empty')} />
          ) : (
            <ul className="grid gap-2">
              {all.map((b) => (
                <li key={b.id} className={CARD}>
                  <div>
                    <p className="font-semibold">
                      {b.itemName} · {b.guestName}
                    </p>
                    <p className="text-sm text-ink-soft">
                      <span className="num">{b.levelPct}%</span>
                      {b.place ? ` · ${b.place}` : ''} ·{' '}
                      {t('bottle.until', { date: format.date(b.expiresOn) })}
                    </p>
                    {b.expired && <Badge tone="warn">{t('bottle.expired')}</Badge>}
                  </div>
                  {b.state === 'stored' ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="lg"
                        variant="secondary"
                        onClick={() =>
                          close.mutate({ params: { id: b.id }, body: { state: 'returned' } }, failed)
                        }
                      >
                        {t('bottle.give')}
                      </Button>
                      <Button
                        size="lg"
                        variant="quiet"
                        onClick={() =>
                          close.mutate({ params: { id: b.id }, body: { state: 'discarded' } }, failed)
                        }
                      >
                        {t('bottle.discard')}
                      </Button>
                    </div>
                  ) : (
                    <Badge>{t(`lost.state.${b.state}`)}</Badge>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </div>
  )
}
