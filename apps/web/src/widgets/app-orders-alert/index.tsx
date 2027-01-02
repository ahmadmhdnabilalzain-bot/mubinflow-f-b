/** A loud call on the till, the kitchen and the office while an app order waits for an answer. */
import { channelsApi } from '@mubinflow/contracts'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useSession } from '@/entities/session'
import { OrderCard } from '@/features/channels/order-card'
import { chime } from '@/features/ordering/chime'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog } from '@/shared/ui'

/** Waiting orders are called again this often. */
const AGAIN_MS = 8_000
const OWN_PAGES = ['/delivery-apps', '/pos/apps']

export function AppOrdersAlert() {
  const { can } = useSession()
  return can('channels.work_orders') ? <Alert /> : null
}

function Alert() {
  const t = useT('channels')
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
  return (
    <Dialog
      open
      onClose={later}
      title={t('alert.title')}
      footer={
        <>
          <Button size="lg" variant="secondary" onClick={later}>
            {t('alert.later')}
          </Button>
          <Link to="/pos/apps" className="inline-flex min-h-14 items-center px-4 font-medium underline">
            {t('alert.open')}
          </Link>
        </>
      }
    >
      <div className="grid gap-3">
        <OrderCard order={first} />
        {rest.length > 0 && <p className="text-ink-soft">{t('alert.more', { count: rest.length })}</p>}
      </div>
    </Dialog>
  )
}
