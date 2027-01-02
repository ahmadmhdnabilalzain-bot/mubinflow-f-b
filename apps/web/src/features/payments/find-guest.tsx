import { type GuestCard, guestsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { call, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog, TextField, useErrorText } from '@/shared/ui'

const LOOKS_LIKE_PHONE = /^[+\d\s()-]{7,}$/

/**
 * By phone, name or regular number. One tap opens it, one picks the guest. Somebody who is here for the
 * first time is added without leaving the sale.
 */
export function FindGuest({ onClose, onPick }: { onClose: () => void; onPick: (guest: GuestCard) => void }) {
  const t = useT('payments')
  const { can } = useSession()
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const found = useApi(guestsApi.lookup, { query: { q: q.trim() }, enabled: q.trim().length >= 2 })
  const none = found.data?.length === 0
  return (
    <Dialog open onClose={onClose} title={t(adding ? 'counter.guest_add' : 'counter.guest')}>
      {adding ? (
        <NewGuest typed={q.trim()} onAdded={onPick} />
      ) : (
        <div className="grid gap-3">
          <TextField
            label={t('counter.guest_search')}
            value={q}
            autoFocus
            autoComplete="off"
            onChange={(e) => setQ(e.target.value)}
          />
          <ul className="grid gap-2">
            {(found.data ?? []).map((g) => (
              <li key={g.id} className="grid">
                <Button size="lg" variant="secondary" onClick={() => onPick(g)}>
                  {g.name} · <span className="num">{g.phoneEnd ?? g.regularNumber}</span>
                </Button>
              </li>
            ))}
          </ul>
          {none && <p className="text-ink-soft">{t('counter.guest_none')}</p>}
          {none && can('guests.edit') && (
            <Button size="lg" onClick={() => setAdding(true)}>
              {t('counter.guest_add')}
            </Button>
          )}
        </div>
      )}
    </Dialog>
  )
}

/** A name, and a phone to find them by next time. Everything else can be added in the guest's file later. */
function NewGuest({ typed, onAdded }: { typed: string; onAdded: (guest: GuestCard) => void }) {
  const t = useT('payments')
  const errorText = useErrorText('guests')
  const isPhone = LOOKS_LIKE_PHONE.test(typed)
  const [name, setName] = useState(isPhone ? '' : typed)
  const [phone, setPhone] = useState(isPhone ? typed : '')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const save = async () => {
    setBusy(true)
    setProblem(null)
    try {
      const made = await call(guestsApi.create, {
        body: { name: name.trim(), phones: phone.trim() ? [phone.trim()] : [] },
      })
      const cards = await call(guestsApi.lookup, { query: { q: made.regularNumber } })
      const card = cards.find((g) => g.id === made.id)
      if (card) onAdded(card)
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <TextField
        label={t('counter.guest_name')}
        value={name}
        autoFocus
        autoComplete="off"
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
      />
      <TextField
        label={t('counter.guest_phone')}
        value={phone}
        inputMode="tel"
        autoComplete="off"
        dir="ltr"
        onChange={(e) => setPhone(e.target.value)}
      />
      {problem && (
        <p role="alert" className="rounded-card bg-warn-soft p-3 font-semibold">
          {problem}
        </p>
      )}
      <Button size="lg" type="submit" busy={busy} disabled={!name.trim()}>
        {t('counter.guest_save')}
      </Button>
    </form>
  )
}
