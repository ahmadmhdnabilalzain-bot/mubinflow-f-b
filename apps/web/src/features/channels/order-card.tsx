import { type AppOrder, channelsApi } from '@mubinflow/contracts'
import { mentionsAllergy } from '@mubinflow/core'
import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, CheckboxField, Dialog, TextField, useErrorText, useToast } from '@/shared/ui'
import { MatchDialog } from './match-dialog.tsx'

const REASONS = ['sold_out', 'too_busy', 'closed', 'other'] as const
const REFRESH = [channelsApi.queue]

/** One app order and what can be done with it. Used on the queue and in the alert. */
export function OrderCard({ order }: { order: AppOrder }) {
  const t = useT('channels')
  const mayAnswer = useSession().can('channels.work_orders')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('channels')
  const [asking, setAsking] = useState<'reject' | 'cancel' | null>(null)
  const [why, setWhy] = useState('')
  const [read, setRead] = useState(false)
  const [address, setAddress] = useState('')
  const noAddress = order.problems.includes('no_address')
  const allergy = order.problems.includes('allergy')
  const [matching, setMatching] = useState<{ sku: string; name: string } | null>(null)
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const accept = useAction(channelsApi.accept, { refreshes: REFRESH })
  const reject = useAction(channelsApi.reject, { refreshes: REFRESH, onDone: () => setAsking(null) })
  const ready = useAction(channelsApi.ready, { refreshes: REFRESH })
  const handOver = useAction(channelsApi.handOver, { refreshes: REFRESH })
  const cancel = useAction(channelsApi.cancel, { refreshes: REFRESH, onDone: () => setAsking(null) })
  const id = { params: { id: order.id } }
  const live = order.state === 'accepted' || order.state === 'ready'

  return (
    <article
      aria-label={`${order.appName} ${order.code}`}
      className="grid gap-3 rounded-card border border-line bg-surface p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">
          {order.appName} <bdi dir="ltr">{order.code}</bdi>
        </h3>
        <span className="flex flex-wrap items-center gap-2">
          <Badge tone={order.state === 'waiting' ? 'warn' : order.state === 'ready' ? 'good' : 'neutral'}>
            {t(`state.${order.state}`)}
          </Badge>
          <span className="num font-semibold">{format.money(order.totalFils)}</span>
        </span>
      </header>
      <p className="text-sm text-ink-soft">
        {format.time(order.placedAt)}
        {order.orderNumber !== null && ` · ${t('order_number', { number: order.orderNumber })}`}
        {order.customerName && ` · ${order.customerName}`}
      </p>
      <ul className="grid gap-1">
        {order.lines.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the lines of a stored order never move
          <li key={i}>
            <span className="num font-semibold">{line.qty}×</span> <bdi>{line.name}</bdi>
            {line.options.length > 0 && (
              <span className="text-ink-soft"> — {line.options.map((o) => o.name).join('، ')}</span>
            )}
            {line.note && <Note text={line.note} />}
            {order.state === 'waiting' && !line.menuItemId && (
              <Button
                variant="secondary"
                size="lg"
                className="mt-1"
                onClick={() => setMatching({ sku: line.sku, name: line.name })}
              >
                {t('which_dish', { name: line.name })}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {order.note && <Note text={order.note} />}
      {allergy && order.state === 'waiting' && mayAnswer && (
        <CheckboxField label={t('allergy_read')} checked={read} onChange={setRead} />
      )}
      {noAddress && order.state === 'waiting' && mayAnswer && (
        <TextField label={t('type.address')} value={address} onChange={(e) => setAddress(e.target.value)} />
      )}
      {order.problems.map((p) => (
        <p key={p} className="text-sm font-medium text-warn">
          {t(`problem.${p}`)}
        </p>
      ))}
      <div className="flex flex-wrap gap-2" hidden={!mayAnswer}>
        {order.state === 'waiting' && (
          <>
            <Button
              size="lg"
              busy={accept.isPending}
              disabled={(allergy && !read) || (noAddress && address.trim().length < 5)}
              onClick={() =>
                accept.mutate(
                  { ...id, body: { allergyRead: read, ...(noAddress ? { address: address.trim() } : {}) } },
                  failed,
                )
              }
            >
              {t('accept')}
            </Button>
            <Button size="lg" variant="secondary" onClick={() => setAsking('reject')}>
              {t('reject')}
            </Button>
          </>
        )}
        {order.state === 'accepted' && (
          <Button size="lg" busy={ready.isPending} onClick={() => ready.mutate(id, failed)}>
            {t('ready')}
          </Button>
        )}
        {live && (
          <>
            <Button
              size="lg"
              variant="secondary"
              busy={handOver.isPending}
              onClick={() => handOver.mutate(id, failed)}
            >
              {t('handed_over')}
            </Button>
            <Button size="lg" variant="quiet" onClick={() => setAsking('cancel')}>
              {t('cancel_order')}
            </Button>
          </>
        )}
      </div>
      <Dialog
        open={asking === 'reject'}
        onClose={() => setAsking(null)}
        title={t('reject_title', { code: order.code })}
      >
        <div className="grid gap-2">
          {REASONS.map((reason) => (
            <Button
              key={reason}
              size="lg"
              variant="secondary"
              busy={reject.isPending}
              onClick={() => reject.mutate({ ...id, body: { reason } }, failed)}
            >
              {t(`reason.${reason}`)}
            </Button>
          ))}
        </div>
      </Dialog>
      <Dialog
        open={asking === 'cancel'}
        onClose={() => setAsking(null)}
        title={t('cancel_order')}
        description={t('cancel_body')}
      >
        <div className="grid gap-2">
          {/* With the sale written this gives money back: it says why, and a manager may have to agree. */}
          {order.invoiced && (
            <TextField label={t('cancel_why')} value={why} onChange={(e) => setWhy(e.target.value)} />
          )}
          {[true, false].map((made) => (
            <Button
              key={String(made)}
              size="lg"
              variant="secondary"
              busy={cancel.isPending}
              disabled={order.invoiced && why.trim().length < 2}
              onClick={() =>
                cancel.mutate(
                  { ...id, body: { made, ...(order.invoiced ? { reason: why.trim() } : {}) } },
                  failed,
                )
              }
            >
              {t(made ? 'made' : 'not_made')}
            </Button>
          ))}
        </div>
      </Dialog>
      {matching && <MatchDialog appId={order.appId} item={matching} onClose={() => setMatching(null)} />}
    </article>
  )
}

/** What was written with the order. About an allergy, it is red and large: nobody may miss it. */
function Note({ text }: { text: string }) {
  return mentionsAllergy(text) ? (
    <span className="flex items-center gap-2 rounded-control bg-danger px-3 py-2 text-lg font-bold text-on-danger">
      <TriangleAlert className="size-5 shrink-0" aria-hidden />
      <bdi>{text}</bdi>
    </span>
  ) : (
    <span className="block rounded-control bg-warn-soft px-3 py-2 text-warn">
      <bdi>{text}</bdi>
    </span>
  )
}
