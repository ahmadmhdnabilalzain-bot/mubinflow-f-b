import { type Call, inboxApi } from '@mubinflow/contracts'
import { MessageSquare, PhoneIncoming, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useSession } from '@/entities/session'
import { CallerFacts } from '@/features/inbox/caller-facts'
import { Phone } from '@/features/inbox/common'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { Button, IconButton, TextArea, useToast } from '@/shared/ui'

/**
 * The order screen, where items are tapped and bills are paid: the call waits in a small bar at the top, out of the way
 * of Send and Bill, until it is asked for. A bill dialog that is already open lies above it.
 */
const BUSY = /^\/pos\/order\//

/**
 * Shows who is calling on every screen of the people who answer the phone. It never takes the focus or covers a dialog,
 * so typing and paying go on.
 */
export function IncomingCall() {
  const { can } = useSession()
  return can('inbox.calls') ? <Calls /> : null
}

const CLOSED = 'mf.calls.closed'

/** A card closed stays closed, also after the screen is reloaded. A few are enough: a call rings for minutes. */
const closedCalls = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(CLOSED) ?? '[]') as string[]
  } catch {
    return []
  }
}
const close = (id: string): string[] => {
  const next = [...closedCalls(), id].slice(-30)
  localStorage.setItem(CLOSED, JSON.stringify(next))
  return next
}

/** A phone has no room for an open card over the work: it starts folded there. */
const narrow = () => window.matchMedia('(max-width: 639px)').matches

function Calls() {
  const t = useT('inbox')
  const { pathname } = useLocation()
  // 'inbox' too: a booking changed or cancelled from the card shows at once.
  const ringing = useApi(inboxApi.ringing, { live: ['inbox.calls', 'inbox'], every: 30_000 })
  const [closed, setClosed] = useState<string[]>(closedCalls)
  const calls = (ringing.data ?? []).filter((c) => !closed.includes(c.id))
  if (calls.length === 0) return null
  return (
    <aside
      aria-label={t('incoming_calls')}
      aria-live="polite"
      className={cx(
        'fixed z-30 grid max-h-[75dvh] gap-2 overflow-y-auto',
        BUSY.test(pathname)
          ? 'inset-x-2 top-1 mx-auto max-w-96'
          : // At the top on a phone, where it covers a heading and not the buttons of a list.
            'start-2 end-2 top-1 sm:top-auto sm:end-auto sm:bottom-2 sm:w-96',
      )}
    >
      {calls.map((call) => (
        <CallCard key={call.id} call={call} onClose={() => setClosed(close(call.id))} />
      ))}
    </aside>
  )
}

function CallCard({ call, onClose }: { call: Call; onClose: () => void }) {
  const t = useT('inbox')
  const { pathname } = useLocation()
  const { can } = useSession()
  const toast = useToast()
  // Decided when the call arrives: whatever is going on then is not pushed aside.
  const [open, setOpen] = useState(
    () => !narrow() && !BUSY.test(window.location.pathname) && !document.querySelector('[role="dialog"]'),
  )
  const [note, setNote] = useState('')
  const save = useAction(inboxApi.note, {
    refreshes: [inboxApi.thread],
    onDone: () => {
      setNote('')
      toast('done', t('note_saved'))
    },
  })
  const { caller } = call
  // Going to a payment folds it away.
  const [seenAt, setSeenAt] = useState(pathname)
  if (seenAt !== pathname) {
    setSeenAt(pathname)
    if (BUSY.test(pathname)) setOpen(false)
  }
  return (
    <section
      aria-label={t('call_from', { who: caller.name ?? call.phone })}
      className="rounded-card border-2 border-brand bg-surface text-ink shadow-2xl"
    >
      <header className="flex items-center gap-2 px-3 py-2">
        <PhoneIncoming className="size-6 shrink-0 text-brand" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">
            <bdi>{caller.name ?? t('unknown_caller')}</bdi>
          </p>
          <p className="text-sm text-ink-soft">
            <Phone number={call.phone} />
            {call.line && ` · ${call.line}`}
          </p>
        </div>
        <Button variant="quiet" size="lg" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t('hide') : t('show')}
        </Button>
        <IconButton label={t('close_call')} size="lg" onClick={onClose}>
          <X className="size-5" aria-hidden />
        </IconButton>
      </header>
      {!open &&
        ((caller.guest?.allergies.length ?? 0) > 0 ||
          [...caller.today, ...caller.next].some(
            (b) => b.status !== 'cancelled' && b.allergies.length > 0,
          )) && <p className="px-3 pb-2 text-sm font-semibold text-danger">{t('has_allergies')}</p>}
      {open && (
        <div className="grid gap-3 border-t border-line p-3">
          <CallerFacts caller={caller} />
          {can('inbox.reply') && (
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (note.trim()) save.mutate({ params: { id: caller.threadId }, body: { text: note } })
              }}
            >
              <TextArea
                label={t('note_about_call')}
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <div className="flex flex-wrap justify-between gap-2">
                <Button
                  type="submit"
                  variant="secondary"
                  size="lg"
                  busy={save.isPending}
                  disabled={!note.trim()}
                >
                  {t('save_note')}
                </Button>
                <Link
                  to={`/inbox?thread=${caller.threadId}`}
                  className="flex min-h-14 items-center gap-2 px-2 text-brand underline"
                >
                  <MessageSquare className="size-4" aria-hidden />
                  {t('open_conversation')}
                </Link>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  )
}
