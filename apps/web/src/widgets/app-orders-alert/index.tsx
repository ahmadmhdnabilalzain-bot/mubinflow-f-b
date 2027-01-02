/**
 * A loud call on the till, the kitchen and the office while an app order waits for an answer. It is a bar that takes
 * its own room: it never covers a sale being taken or takes the keyboard. The whole order opens only when asked for.
 */
import { channelsApi } from '@mubinflow/contracts'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { useSession } from '@/entities/session'
import { OrderCard } from '@/features/channels/order-card'
import { chime } from '@/features/ordering/chime'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Dialog, useErrorText, useToast } from '@/shared/ui'

/** Waiting orders are called again this often. */
const AGAIN_MS = 8_000
const OWN_PAGES = ['/delivery-apps', '/pos/apps']

export function AppOrdersAlert() {
  const { can } = useSession()
  return can('channels.work_orders') ? <Alert /> : null
}

function Alert() {
  const t = useT('channels')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('channels')
  const accept = useAction(channelsApi.accept, { refreshes: [channelsApi.queue] })
  const [looking, setLooking] = useState(false)
  const { pathname } = useLocation()
  const queue = useApi(channelsApi.queue, { live: ['channels'], every: 30_000 })
  const waiting = queue.data?.waiting ?? []
  const [put, setPut] = useState<string[]>([])
  const fresh = waiting.filter((o) => !put.includes(o.id))
  const ringing = waiting.length > 0
  useEffect(() => {
    if (!ringing) return
    const ring = () => {
      // A browser that has not been tapped yet stays silent. The order is on the screen all the same.
      try {
        chime()
      } catch {}
    }
    ring()
    const timer = setInterval(ring, AGAIN_MS)
    return () => clearInterval(timer)
  }, [ringing])
  const [first, ...rest] = fresh
  // The orders page already shows them.
  if (!first || OWN_PAGES.includes(pathname)) return null
  const later = () => setPut(waiting.map((o) => o.id))
  // A dish the app named that is none of ours has to be picked first, which needs the whole order.
  const ready = first.lines.every((line) => line.menuItemId)
  return (
    <section
      aria-label={t('alert.title')}
      className="flex shrink-0 flex-wrap items-center gap-3 border-b-2 border-warn bg-warn-soft px-4 py-2"
    >
      <p className="min-w-0 flex-1" role="status">
        <span className="font-semibold">{t('alert.title')}</span> · {first.appName}{' '}
        <bdi dir="ltr">{first.code}</bdi> · <span className="num">{format.money(first.totalFils)}</span>
        {rest.length > 0 && (
          <span className="text-ink-soft"> · {t('alert.more', { count: rest.length })}</span>
        )}
      </p>
      {ready && (
        <Button
          size="lg"
          busy={accept.isPending}
          onClick={() =>
            accept.mutate({ params: { id: first.id } }, { onError: (e) => toast('error', errorText(e)) })
          }
        >
          {t('accept')}
        </Button>
      )}
      <Button size="lg" variant="secondary" onClick={() => setLooking(true)}>
        {t('alert.look')}
      </Button>
      <Button size="lg" variant="quiet" onClick={later}>
        {t('alert.later')}
      </Button>
      <Dialog open={looking} onClose={() => setLooking(false)} title={t('alert.title')}>
        <OrderCard order={first} />
      </Dialog>
    </section>
  )
}
