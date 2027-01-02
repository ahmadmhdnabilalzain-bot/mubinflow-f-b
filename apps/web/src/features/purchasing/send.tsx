import { type OrderSend, type PurchaseOrder, purchasingApi, type Supplier } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import { Mail, MessageCircle } from 'lucide-react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, useErrorText } from '@/shared/ui'

const PROBLEMS = ['window_closed', 'not_connected', 'too_late', 'unknown_outcome', 'address_refused'] as const

const toneOf = (send: OrderSend) =>
  send.status === 'failed' ? 'text-warn' : send.confirmedAt ? 'text-brand' : 'text-ink-soft'

/** What is known about the last try of each way of sending: on its way, arrived, opened, confirmed, or why not. */
export function SendState({ order }: { order: PurchaseOrder }) {
  const t = useT('purchasing')
  const format = useFormat()
  const latest = [...new Map([...order.sends].reverse().map((s) => [s.channel, s])).values()]
  if (latest.length === 0) return null
  const text = (s: OrderSend) => {
    if (s.confirmedAt) return t('send.confirmed', { time: format.dateTime(s.confirmedAt) })
    if (s.status === 'failed') {
      const known = PROBLEMS.find((p) => p === s.problem)
      return t(
        `send.problem.${known ?? (s.problem?.startsWith('provider:') ? 'provider' : 'unknown_outcome')}`,
      )
    }
    if (s.openedAt) return t('send.opened', { time: format.dateTime(s.openedAt) })
    return t(`send.is.${s.status}`)
  }
  return (
    <ul className="my-2 grid gap-1 text-sm" aria-live="polite">
      {latest.map((s) => (
        <li key={s.id} className={toneOf(s)}>
          {t(`send.by.${s.channel}`)} <bdi dir="ltr">{s.recipient}</bdi>: {text(s)}
        </li>
      ))}
    </ul>
  )
}

/** One tap for each way the branch can send, and WhatsApp on the person's own phone when nothing is connected. */
export function SendButtons({
  order,
  supplier,
  message,
}: {
  order: PurchaseOrder
  supplier: Supplier | undefined
  /** The order in words, for a chat opened by hand. */
  message: string
}) {
  const t = useT('purchasing')
  const errorText = useErrorText('purchasing')
  const channels = useApi(purchasingApi.channels, { live: ['purchasing'] })
  const send = useAction(purchasingApi.sendOrder, { refreshes: [purchasingApi.orders] })
  const phone = supplier?.phone ? normalisePhone(supplier.phone) : null
  const go = (channel: 'email' | 'whatsapp') => send.mutate({ params: { id: order.id }, body: { channel } })
  return (
    <>
      {channels.data?.whatsapp && phone && (
        <Button
          icon={<MessageCircle className="size-4" aria-hidden />}
          busy={send.isPending}
          onClick={() => go('whatsapp')}
        >
          {t('send.whatsapp')}
        </Button>
      )}
      {channels.data?.email && supplier?.email && (
        <Button
          icon={<Mail className="size-4" aria-hidden />}
          busy={send.isPending}
          onClick={() => go('email')}
        >
          {t('send.email')}
        </Button>
      )}
      {phone && (!channels.data?.whatsapp || order.sends.some((s) => s.status === 'failed')) && (
        <a
          className="inline-flex min-h-11 items-center px-2 font-medium text-brand underline"
          href={`https://wa.me/${phone.slice(1)}?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noreferrer"
        >
          {t('send.open_whatsapp')}
        </a>
      )}
      {send.error && (
        <p role="alert" className="w-full text-danger">
          {errorText(send.error)}
        </p>
      )}
    </>
  )
}
