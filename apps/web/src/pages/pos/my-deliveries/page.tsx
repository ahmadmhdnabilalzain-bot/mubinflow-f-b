import { type BodyOf, channelsApi, type Delivery, type Driver } from '@mubinflow/contracts'
import { Camera, MapPin, Phone } from 'lucide-react'
import { useState } from 'react'
import { useLeaveAnyway } from '@/features/channels/leave-anyway.tsx'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { uploadFile, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  QueryView,
  ScreenBody,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [channelsApi.deliveries]

/** The driver's own phone: what to take, where to, how much to collect, and that it arrived. */
export default function MyDeliveriesPage() {
  const t = useT('channels')
  const board = useApi(channelsApi.deliveries, { live: ['channels', 'ordering'], every: 30_000 })
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('mine.title')} />
      <ScreenBody className="p-3 sm:p-4">
        <div className="mx-auto grid max-w-lg gap-3">
          <QueryView query={board}>
            {(data) => {
              const me = data.drivers.find((d) => d.id === data.me)
              if (!me) return <EmptyState title={t('mine.not_a_driver')} />
              const own = data.deliveries.filter((d) => d.driverId === me.id)
              return (
                <>
                  {data.roadNotices.map((notice) => (
                    <p
                      key={notice}
                      role="note"
                      className="rounded-control bg-warn-soft p-3 font-medium text-warn"
                    >
                      {t(`road.${notice}`)}
                    </p>
                  ))}
                  <Day me={me} deliveries={own} proofRequired={data.proofRequired} />
                </>
              )
            }}
          </QueryView>
        </div>
      </ScreenBody>
    </div>
  )
}

function useFailed() {
  const toast = useToast()
  const errorText = useErrorText('channels')
  return { onError: (e: unknown) => toast('error', errorText(e)) }
}

function Day({
  me,
  deliveries,
  proofRequired,
}: {
  me: Driver
  deliveries: Delivery[]
  proofRequired: boolean
}) {
  const t = useT('channels')
  const format = useFormat()
  const failed = useFailed()
  const duty = useAction(channelsApi.duty, { refreshes: REFRESH })
  const leave = useAction(channelsApi.leave, { refreshes: REFRESH })
  const early = useLeaveAnyway()
  const takeAll = (orderIds: string[], anyway?: boolean) =>
    leave.mutate(
      { params: { id: me.id }, body: { orderIds, anyway } },
      { onError: (e) => early.refused(e, () => takeAll(orderIds, true)) || failed.onError(e) },
    )
  const ready = deliveries.filter((d) => d.state === 'assigned' && d.foodReady)
  const open = deliveries.filter((d) => d.state !== 'delivered')
  const held = me.cashToHandInFils + me.floatFils
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-lg" role="status">
          {held > 0 ? t('mine.holding', { amount: format.money(held) }) : t('mine.nothing_held')}
        </p>
        <Button
          size="lg"
          variant="secondary"
          busy={duty.isPending}
          aria-pressed={me.onDutySince !== null}
          onClick={() => duty.mutate({ params: { id: me.id }, body: { on: !me.onDutySince } }, failed)}
        >
          {t(me.onDutySince ? 'mine.stop' : 'mine.start')}
        </Button>
      </div>
      {ready.length > 1 && (
        <Button size="lg" busy={leave.isPending} onClick={() => takeAll(ready.map((d) => d.orderId))}>
          {t('mine.leave_all', { count: ready.length })}
        </Button>
      )}
      {open.length === 0 && <EmptyState title={t('drivers.none_mine')} />}
      {open.map((d) => (
        <Stop key={d.orderId} delivery={d} proofRequired={proofRequired} />
      ))}
      {early.dialog}
    </>
  )
}

function Stop({ delivery: d, proofRequired }: { delivery: Delivery; proofRequired: boolean }) {
  const t = useT('channels')
  const format = useFormat()
  const failed = useFailed()
  const [closing, setClosing] = useState<'delivered' | 'failed' | null>(null)
  const state = useAction(channelsApi.deliveryState, { refreshes: REFRESH, onDone: () => setClosing(null) })
  const id = { id: d.orderId }
  const early = useLeaveAnyway()
  type Move = BodyOf<typeof channelsApi.deliveryState>
  const move = (body: Move) =>
    state.mutate(
      { params: id, body },
      { onError: (e) => early.refused(e, () => move({ ...body, anyway: true })) || failed.onError(e) },
    )
  return (
    <article
      aria-label={t('delivery.order', { number: d.orderNumber })}
      className="grid gap-3 rounded-card border border-line bg-surface p-4"
    >
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-2xl font-bold">{t('delivery.order', { number: d.orderNumber })}</h2>
        <Badge tone={d.foodReady ? 'good' : 'neutral'}>
          {d.state === 'out'
            ? t('delivery.state.out')
            : t(d.foodReady ? 'delivery.food_ready' : 'mine.cooking')}
        </Badge>
      </header>
      {d.state === 'failed' && (
        <p role="status" className="rounded-control bg-warn-soft p-3 font-medium text-warn">
          {t('delivery.state.failed')}
          {d.reason && (
            <>
              {': '}
              <bdi>{d.reason}</bdi>
            </>
          )}
        </p>
      )}
      <p className="text-xl">
        <bdi>{d.address}</bdi>
      </p>
      {d.customerName && (
        <p className="text-ink-soft">
          <bdi>{d.customerName}</bdi>
        </p>
      )}
      <p className="text-xl font-semibold">
        {d.toCollectFils > 0
          ? t('delivery.collect', { amount: format.money(d.toCollectFils) })
          : t('delivery.paid')}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <a
          className="flex min-h-14 items-center justify-center gap-2 rounded-control border border-line"
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.address)}`}
          target="_blank"
          rel="noreferrer"
        >
          <MapPin className="size-5" aria-hidden />
          {t('mine.map')}
        </a>
        {d.phone && (
          <a
            className="flex min-h-14 items-center justify-center gap-2 rounded-control border border-line"
            href={`tel:${d.phone}`}
          >
            <Phone className="size-5" aria-hidden />
            {t('mine.call')}
          </a>
        )}
      </div>
      {d.state !== 'out' && (
        <Button size="lg" busy={state.isPending} onClick={() => move({ state: 'out' })}>
          {t(d.state === 'failed' ? 'delivery.again' : 'delivery.out')}
        </Button>
      )}
      {d.state !== 'failed' && (
        <div className="grid grid-cols-2 gap-2">
          <Button
            size="lg"
            variant={d.state === 'out' ? 'primary' : 'secondary'}
            onClick={() => setClosing('delivered')}
          >
            {t('delivery.delivered')}
          </Button>
          <Button size="lg" variant="quiet" onClick={() => setClosing('failed')}>
            {t('delivery.failed')}
          </Button>
        </div>
      )}
      {closing === 'delivered' && (
        <Proof
          required={proofRequired}
          busy={state.isPending}
          onClose={() => setClosing(null)}
          onDone={(proof) => move({ state: 'delivered', ...proof })}
        />
      )}
      {closing === 'failed' && (
        <Why
          busy={state.isPending}
          onClose={() => setClosing(null)}
          onDone={(reason) => move({ state: 'failed', reason })}
        />
      )}
      {early.dialog}
    </article>
  )
}

function Proof({
  required,
  busy,
  onClose,
  onDone,
}: {
  required: boolean
  busy: boolean
  onClose: () => void
  onDone: (proof: { proofName: string; proofFileId: string | null }) => void
}) {
  const t = useT('channels')
  const failed = useFailed()
  const [name, setName] = useState('')
  const [fileId, setFileId] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const picture = (file: File | undefined) => {
    if (!file) return
    setSending(true)
    uploadFile(file)
      .then((r) => setFileId(r.id))
      .catch(failed.onError)
      .finally(() => setSending(false))
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('delivery.delivered')}
      description={t(required ? 'mine.proof_needed' : 'mine.proof_optional')}
      footer={
        <Button
          size="lg"
          busy={busy || sending}
          disabled={required && !name.trim() && !fileId}
          onClick={() => onDone({ proofName: name, proofFileId: fileId })}
        >
          {t('mine.confirm')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField label={t('mine.who')} value={name} onChange={(e) => setName(e.target.value)} />
        <label className="flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-control border border-line">
          <Camera className="size-5" aria-hidden />
          {t(fileId ? 'mine.photo_taken' : 'mine.photo')}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => picture(e.target.files?.[0])}
          />
        </label>
      </div>
    </Dialog>
  )
}

function Why({
  busy,
  onClose,
  onDone,
}: {
  busy: boolean
  onClose: () => void
  onDone: (reason: string) => void
}) {
  const t = useT('channels')
  const [reason, setReason] = useState('')
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('delivery.failed')}
      footer={
        <Button size="lg" busy={busy} disabled={!reason.trim()} onClick={() => onDone(reason)}>
          {t('delivery.failed')}
        </Button>
      }
    >
      <TextField label={t('delivery.why')} value={reason} onChange={(e) => setReason(e.target.value)} />
    </Dialog>
  )
}
