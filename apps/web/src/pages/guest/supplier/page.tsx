import { purchasingApi, type SupplierPortal } from '@mubinflow/contracts'
import { Check } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router'
import { GuestPage } from '@/features/guests/guest-chrome'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  EmptyState,
  MoneyField,
  QueryView,
  SelectField,
  Tabs,
  TextField,
  useErrorText,
} from '@/shared/ui'
import { sendSupplierFile } from './send-file.ts'

type Order = SupplierPortal['orders'][number]

/** A supplier's own page, opened with their link: their orders, their prices, and what they send back. */
export default function SupplierPortalPage() {
  const { token = '' } = useParams()
  const portal = useApi(purchasingApi.portal, { params: { token } })
  const t = useT('purchasing')
  return (
    <GuestPage>
      {portal.error && (portal.error as { code?: string }).code === 'link_ended' ? (
        <p role="status" className="text-center text-lg font-medium">
          {t('errors.link_ended')}
        </p>
      ) : (
        <QueryView query={portal}>{(data) => <Portal token={token} data={data} />}</QueryView>
      )}
    </GuestPage>
  )
}

function Portal({ token, data }: { token: string; data: SupplierPortal }) {
  const t = useT('purchasing')
  const [tab, setTab] = useState('orders')
  return (
    <>
      <div className="grid gap-1 text-center">
        <h1 className="text-2xl font-semibold">{data.companyName}</h1>
        <p className="text-ink-soft">{t('supplier_page.to', { supplier: data.supplierName })}</p>
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'orders', label: t('portal.orders'), content: <Orders token={token} data={data} /> },
          { key: 'files', label: t('portal.files'), content: <SendFile token={token} data={data} /> },
          { key: 'prices', label: t('portal.prices'), content: <Prices token={token} data={data} /> },
        ]}
      />
      <Sent sent={data.sent} />
    </>
  )
}

function Orders({ token, data }: { token: string; data: SupplierPortal }) {
  const t = useT('purchasing')
  if (data.orders.length === 0) return <EmptyState title={t('portal.no_orders')} />
  return (
    <ul className="grid gap-3">
      {data.orders.map((o) => (
        <li key={o.id} className="grid gap-3 rounded-card border border-line bg-surface p-4">
          <OrderCard token={token} order={o} />
        </li>
      ))}
    </ul>
  )
}

function OrderCard({ token, order }: { token: string; order: Order }) {
  const t = useT('purchasing')
  const format = useFormat()
  const errorText = useErrorText('purchasing')
  const refreshes = [purchasingApi.portal]
  const confirm = useAction(purchasingApi.portalConfirm, { refreshes })
  const [changing, setChanging] = useState(false)
  const open = order.status === 'approved' || order.status === 'sent'
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{t('supplier_page.title', { number: order.number })}</h2>
        <Badge>{t(`portal.order.${order.status}`)}</Badge>
      </div>
      <p className="text-sm text-ink-soft">
        {order.branchName}
        {order.expectedOn && ` · ${t('message.date', { date: format.date(order.expectedOn) })}`}
      </p>
      {order.note && <p>{order.note}</p>}
      {changing ? (
        <Change token={token} order={order} onDone={() => setChanging(false)} />
      ) : (
        <ul className="grid gap-1">
          {order.lines.map((l) => (
            <li key={l.id} className="flex justify-between gap-3">
              <span>{l.name}</span>
              <bdi className="num font-medium">
                {t('orders.packs', { count: format.number(l.packs / 1_000), pack: l.packName })}
              </bdi>
            </li>
          ))}
        </ul>
      )}
      {confirm.error && (
        <p role="alert" className="text-danger">
          {errorText(confirm.error)}
        </p>
      )}
      {open && !changing && (
        <div className="flex flex-wrap gap-2">
          {order.confirmed ? (
            <p role="status" className="font-medium">
              {t('supplier_page.thanks')}
            </p>
          ) : (
            <Button
              size="lg"
              icon={<Check className="size-5" aria-hidden />}
              busy={confirm.isPending}
              onClick={() => confirm.mutate({ params: { token }, body: { orderId: order.id } })}
            >
              {t('supplier_page.confirm')}
            </Button>
          )}
          <Button size="lg" variant="secondary" onClick={() => setChanging(true)}>
            {t('portal.change')}
          </Button>
        </div>
      )}
    </>
  )
}

function Change({ token, order, onDone }: { token: string; order: Order; onDone: () => void }) {
  const t = useT('purchasing')
  const errorText = useErrorText('purchasing')
  const [packs, setPacks] = useState(() =>
    Object.fromEntries(order.lines.map((l) => [l.id, String(l.packs / 1_000)])),
  )
  const [date, setDate] = useState(order.expectedOn ?? '')
  const [note, setNote] = useState('')
  const send = useAction(purchasingApi.portalChange, {
    refreshes: [purchasingApi.portal],
    onDone,
  })
  const changed = order.lines
    .map((l) => ({ orderLineId: l.id, packs: Math.round(Number(packs[l.id]) * 1_000), was: l.packs }))
    .filter((l) => Number.isFinite(l.packs) && l.packs >= 0 && l.packs !== l.was)
    .map(({ orderLineId, packs }) => ({ orderLineId, packs }))
  const expectedOn = date && date !== order.expectedOn ? date : null
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        send.mutate({
          params: { token },
          body: { orderId: order.id, lines: changed, expectedOn, note: note.trim() || null },
        })
      }}
    >
      {order.lines.map((l) => (
        <TextField
          key={l.id}
          label={`${l.name} (${l.packName})`}
          inputMode="decimal"
          dir="ltr"
          value={packs[l.id] ?? ''}
          onChange={(e) => setPacks((x) => ({ ...x, [l.id]: e.target.value }))}
        />
      ))}
      <TextField
        type="date"
        label={t('portal.new_date')}
        value={date}
        onChange={(e) => setDate(e.target.value)}
      />
      <TextField label={t('note')} value={note} onChange={(e) => setNote(e.target.value)} />
      {send.error && (
        <p role="alert" className="text-danger">
          {errorText(send.error)}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="lg" busy={send.isPending} disabled={!changed.length && !expectedOn}>
          {t('portal.propose')}
        </Button>
        <Button size="lg" variant="secondary" onClick={onDone}>
          {t('common:cancel')}
        </Button>
      </div>
    </form>
  )
}

function SendFile({ token, data }: { token: string; data: SupplierPortal }) {
  const t = useT('purchasing')
  const errorText = useErrorText('purchasing')
  const portal = useApi(purchasingApi.portal, { params: { token } })
  const [kind, setKind] = useState<'delivery_note' | 'bill'>('delivery_note')
  const [orderId, setOrderId] = useState('')
  const [reference, setReference] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle')
  const [error, setError] = useState<unknown>(null)
  const send = async () => {
    if (!file) return
    setState('busy')
    setError(null)
    try {
      await sendSupplierFile(token, { kind, orderId, reference, file })
      setState('sent')
      setReference('')
      await portal.refetch()
    } catch (e) {
      setError(e)
      setState('idle')
    }
  }
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
    >
      <SelectField
        label={t('portal.what')}
        value={kind}
        onChange={(e) => setKind(e.target.value as 'delivery_note' | 'bill')}
        options={[
          { value: 'delivery_note', label: t('portal.kind.delivery_note') },
          { value: 'bill', label: t('portal.kind.bill') },
        ]}
      />
      <SelectField
        label={t('portal.for_order')}
        value={orderId}
        onChange={(e) => setOrderId(e.target.value)}
        options={[
          { value: '', label: t('portal.no_order') },
          ...data.orders.map((o) => ({
            value: o.id,
            label: t('supplier_page.title', { number: o.number }),
          })),
        ]}
      />
      <TextField
        label={t('portal.reference')}
        value={reference}
        onChange={(e) => setReference(e.target.value)}
      />
      <TextField
        type="file"
        accept="image/*,application/pdf"
        label={t('portal.file')}
        onChange={(e) => {
          setFile((e.target as HTMLInputElement).files?.[0] ?? null)
          setState('idle')
        }}
      />
      {error !== null && (
        <p role="alert" className="text-danger">
          {errorText(error)}
        </p>
      )}
      {state === 'sent' && (
        <p role="status" className="font-medium">
          {t('portal.sent_ok')}
        </p>
      )}
      <Button type="submit" size="lg" busy={state === 'busy'} disabled={!file}>
        {t('portal.send')}
      </Button>
    </form>
  )
}

function Prices({ token, data }: { token: string; data: SupplierPortal }) {
  const t = useT('purchasing')
  const format = useFormat()
  const errorText = useErrorText('purchasing')
  const [prices, setPrices] = useState<Record<string, number | null>>({})
  const send = useAction(purchasingApi.portalPrices, {
    refreshes: [purchasingApi.portal],
    onDone: () => setPrices({}),
  })
  if (data.prices.length === 0) return <EmptyState title={t('portal.no_prices')} />
  const key = (p: SupplierPortal['prices'][number]) => `${p.ingredientId}:${p.packName}`
  const changed = data.prices.flatMap((p) => {
    const priceFils = prices[key(p)]
    return priceFils === null || priceFils === undefined || priceFils === p.priceFils
      ? []
      : [{ ingredientId: p.ingredientId, packName: p.packName, packQty: p.packQty, priceFils }]
  })
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        send.mutate({ params: { token }, body: { lines: changed } })
      }}
    >
      <p className="text-ink-soft">{t('portal.prices_intro')}</p>
      {data.prices.map((p) => (
        <MoneyField
          key={key(p)}
          label={t('portal.price_of', { item: p.name, pack: p.packName, now: format.money(p.priceFils) })}
          value={prices[key(p)] ?? null}
          onChange={(value) => setPrices((x) => ({ ...x, [key(p)]: value }))}
        />
      ))}
      {send.error && (
        <p role="alert" className="text-danger">
          {errorText(send.error)}
        </p>
      )}
      <Button type="submit" size="lg" busy={send.isPending} disabled={!changed.length}>
        {t('portal.propose')}
      </Button>
    </form>
  )
}

function Sent({ sent }: { sent: SupplierPortal['sent'] }) {
  const t = useT('purchasing')
  const format = useFormat()
  if (sent.length === 0) return null
  return (
    <section className="grid gap-2">
      <h2 className="font-semibold">{t('portal.sent_title')}</h2>
      <ul className="grid gap-2">
        {sent.map((s) => (
          <li
            key={s.id}
            className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-2"
          >
            <span>
              {t(`portal.kind.${s.kind}`)}
              {s.reference && <bdi> {s.reference}</bdi>}
              <span className="block text-sm text-ink-soft">
                {format.date(s.at)}
                {s.reason && ` · ${s.reason}`}
              </span>
            </span>
            <Badge>{t(`portal.status.${s.status}`)}</Badge>
          </li>
        ))}
      </ul>
    </section>
  )
}
