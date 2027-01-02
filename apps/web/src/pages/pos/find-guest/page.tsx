import { type GuestCard, guestsApi } from '@mubinflow/contracts'
import { ArrowLeft, Plus } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { Family } from '@/features/guests/family'
import { GuestForm } from '@/features/guests/guest-form'
import { Names, Needs } from '@/features/guests/parts'
import { Owed } from '@/features/guests/promises'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Badge, Button, EmptyState } from '@/shared/ui'

/** At the till, the door or the table: who is this, and what must we know? */
export default function FindGuestPage() {
  const t = useT('guests')
  const { can } = useSession()
  const [q, setQ] = useState('')
  const typed = useDeferredValue(q.trim())
  const [adding, setAdding] = useState(false)
  const asked = typed.length >= 3
  const found = useApi(guestsApi.lookup, { query: { q: typed }, enabled: asked, keepPrevious: true })
  const matches = asked ? (found.data ?? []) : []
  const digits = /^[+\d\s-]+$/.test(typed)
  return (
    <main className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-2xl gap-4 p-4">
        <header className="flex items-center gap-3">
          <Link
            to="/"
            className="grid size-14 place-items-center rounded-control border border-line bg-surface"
          >
            <ArrowLeft className="size-6 rtl:-scale-x-100" aria-hidden />
            <span className="sr-only">{t('find.back')}</span>
          </Link>
          <h1 className="flex-1 text-2xl font-semibold">{t('find.title')}</h1>
          {can('guests.edit') && (
            <Button size="lg" icon={<Plus className="size-5" aria-hidden />} onClick={() => setAdding(true)}>
              {t('find.add')}
            </Button>
          )}
        </header>
        <label className="grid gap-1.5">
          <span className="text-sm font-medium">{t('find.search')}</span>
          <input
            type="search"
            // biome-ignore lint/a11y/noAutofocus: the only thing to do on this screen is type
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="h-16 w-full rounded-control border border-line bg-surface px-4 text-2xl"
          />
          <span className="text-ink-soft">{t('find.hint')}</span>
        </label>
        {asked && !found.isPending && matches.length === 0 && <EmptyState title={t('find.none')} />}
        <ul className="grid gap-3">
          {matches.map((g) => (
            <Match key={g.id} guest={g} />
          ))}
        </ul>
      </div>
      {adding && (
        <GuestForm
          guest={null}
          start={digits ? { phone: typed } : { name: typed }}
          onClose={() => setAdding(false)}
          onSaved={(saved) => setQ(saved.regularNumber)}
        />
      )}
    </main>
  )
}

function Match({ guest }: { guest: GuestCard }) {
  const t = useT('guests')
  return (
    <li className="grid gap-2 rounded-card border border-line bg-surface p-4 text-lg">
      <p className="flex flex-wrap items-center gap-2">
        <span className="text-2xl font-semibold">{guest.name}</span>
        <span className="num font-semibold">{guest.regularNumber}</span>
        {guest.vip && <Badge tone="info">{t('badge.vip')}</Badge>}
        {guest.blocked && <Badge tone="danger">{t('badge.blocked')}</Badge>}
      </p>
      <p className="text-ink-soft">
        {guest.phoneEnd && `${t('find.phone_end', { end: guest.phoneEnd })} · `}
        {t('find.visits', { count: guest.visits })}
      </p>
      <Needs allergies={guest.allergies} avoids={guest.avoids} />
      <Family kids={guest.children} />
      <Owed promises={guest.promises} />
      {guest.usual.length > 0 && (
        <p>
          {t('today.usually', { items: '' })}
          <Names items={guest.usual} />
        </p>
      )}
      {guest.note && <p>{guest.note}</p>}
    </li>
  )
}
