import { type IftarBoard, type IftarOrder, iftarApi } from '@mubinflow/contracts'
import { Check, Moon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useNow } from '@/entities/order'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Button, Dialog } from '@/shared/ui'

/** The countdown is there from three hours before Maghrib until half an hour after it. */
const showing = (board: IftarBoard | undefined, now: number): board is IftarBoard => {
  if (!board?.enabled || !board.maghribAt || board.orders.length === 0) return false
  const left = Date.parse(board.maghribAt) - now
  return left < 3 * 3_600_000 && left > -30 * 60_000
}

/** "1:05:09" or "23:14". */
export function countdown(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  const parts = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
  const shown = parts[0] ? parts : parts.slice(1)
  return shown.map((n, i) => (i === 0 ? String(n) : String(n).padStart(2, '0'))).join(':')
}

const notReady = (orders: readonly IftarOrder[]) =>
  orders.filter((o) => o.state !== 'ready' && o.state !== 'served').length

function Countdown({ board, now }: { board: IftarBoard; now: number }) {
  const t = useT('ordering')
  const format = useFormat()
  const left = Date.parse(board.maghribAt as string) - now
  return (
    <span className="flex flex-wrap items-center gap-x-4">
      <Moon className="size-7 shrink-0" aria-hidden />
      <span className="text-xl font-semibold">
        {t('iftar.maghrib', { time: format.time(board.maghribAt as string) })}
      </span>
      {left > 0 ? (
        <span className="text-3xl font-bold num" dir="ltr" data-testid="iftar-countdown">
          {countdown(left)}
        </span>
      ) : (
        <span className="text-2xl font-bold">{t('iftar.now')}</span>
      )}
      <span className="text-lg font-semibold">
        {t('iftar.still', { count: notReady(board.orders), total: board.orders.length })}
      </span>
    </span>
  )
}

const barClass = (left: number) =>
  cx(
    'flex min-h-16 w-full items-center border-b border-line px-3 py-2 text-start',
    left < 15 * 60_000 ? 'bg-warn-soft' : 'bg-sunken',
  )

/** On the kitchen screen: the countdown, and the tables behind it. */
export function KitchenIftarBar() {
  const t = useT('ordering')
  const board = useApi(iftarApi.iftarKitchen, { live: ['ordering'] })
  const now = useNow(1000)
  const [open, setOpen] = useState(false)
  if (!showing(board.data, now)) return null
  const data = board.data
  return (
    <>
      <button
        type="button"
        className={barClass(Date.parse(data.maghribAt as string) - now)}
        onClick={() => setOpen(true)}
      >
        <Countdown board={data} now={now} />
      </button>
      {open && (
        <Dialog open onClose={() => setOpen(false)} title={t('iftar.title')}>
          <IftarOrders board={data} />
        </Dialog>
      )}
    </>
  )
}

/** On the waiters' screens: the same countdown, opening the page the food is carried out from. */
export function RunnerIftarBar() {
  const board = useApi(iftarApi.iftarRunners, { live: ['ordering'] })
  const now = useNow(1000)
  if (!showing(board.data, now)) return null
  return (
    <Link to="/pos/iftar" className={barClass(Date.parse(board.data.maghribAt as string) - now)}>
      <Countdown board={board.data} now={now} />
    </Link>
  )
}

const STATE_ORDER: IftarOrder['state'][] = ['ready', 'waiting', 'cooking', 'held', 'served']

/** Every table that breaks its fast with us, what is ready first. */
export function IftarOrders({
  board,
  onServe,
}: {
  board: IftarBoard
  /** Given to those who carry: marks the ready food as on the table. */
  onServe?: ((order: IftarOrder) => void) | undefined
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const orders = [...board.orders].sort(
    (a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || a.number - b.number,
  )
  return (
    <ul className="grid gap-2">
      {orders.map((order) => (
        <li
          key={order.orderId}
          aria-label={order.where}
          className={cx(
            'flex flex-wrap items-center gap-3 rounded-card border-2 bg-surface px-3 py-2',
            order.state === 'ready' ? 'border-good' : 'border-line',
          )}
        >
          <div className="min-w-0 flex-1">
            <p className="text-2xl font-semibold">
              <bdi>{order.where}</bdi>
            </p>
            <p className="text-lg">
              {order.dishes.map((d) => `${d.qty / 1000} × ${localName(d)}`).join(t('list_comma'))}
            </p>
          </div>
          <p className="text-xl font-semibold">
            {order.state === 'held' && order.startsAt
              ? t('iftar.starts', { time: format.time(order.startsAt) })
              : t(`iftar.state_${order.state}`)}
          </p>
          {onServe && order.state === 'ready' && (
            <Button size="lg" onClick={() => onServe(order)} icon={<Check className="size-6" aria-hidden />}>
              {t('iftar.serve')}
            </Button>
          )}
        </li>
      ))}
    </ul>
  )
}
