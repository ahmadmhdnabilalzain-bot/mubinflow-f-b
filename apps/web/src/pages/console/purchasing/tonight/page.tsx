import type { PurchaseOrder } from '@mubinflow/contracts'
import { purchasingApi, type TonightOrder } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { markSeen, seenKeys, useSending } from '@/shared/lib/sending-key.ts'
import {
  AlreadySaved,
  Button,
  Card,
  EmptyState,
  ExportButton,
  LinkButton,
  PageHeader,
  PrintButton,
  QueryView,
  SavedLately,
  TextField,
  useErrorText,
} from '@/shared/ui'

type Line = TonightOrder['lines'][number]

export default function TonightPage() {
  const t = useT('purchasing')
  const name = useLocalName()
  const plan = useApi(purchasingApi.tonight, { live: ['purchasing', 'stock', 'reservations'] })
  const supplierOf = (o: TonightOrder) => (o.supplier ? name(o.supplier) : t('orders.no_supplier'))
  return (
    <>
      <PageHeader
        title={t('tonight.title')}
        intro={t('tonight.intro')}
        actions={
          <>
            <ExportButton
              fileName="order-tonight"
              rows={(plan.data ?? []).flatMap((o) => o.lines.map((l) => ({ ...l, order: o })))}
              columns={[
                { header: t('suppliers.one'), value: (r) => supplierOf(r.order) },
                { header: t('ingredient'), value: name },
                { header: t('pack'), value: (r) => r.packName },
                { header: t('pack_count'), kind: 'number', value: (r) => r.packs / 1_000 },
                { header: t('pack_price'), kind: 'money', value: (r) => r.priceFils },
                { header: t('tonight.arrives'), kind: 'date', value: (r) => r.order.arrivesOn },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <QueryView query={plan}>
        {(orders) =>
          orders.length === 0 ? (
            <EmptyState title={t('tonight.nothing')} body={t('tonight.nothing_body')} />
          ) : (
            <div className="grid gap-4">
              {orders.map((o) => (
                <Order key={o.supplier?.id ?? 'none'} order={o} title={supplierOf(o)} />
              ))}
            </div>
          )
        }
      </QueryView>
      <Seasons />
    </>
  )
}

/** What the buyer knows about holidays and Ramadan here, which no history of a new venue can tell. */
function Seasons() {
  const t = useT('purchasing')
  const { can } = useSession()
  const settings = useApi(purchasingApi.settings)
  const save = useAction(purchasingApi.saveSettings, {
    refreshes: [purchasingApi.settings, purchasingApi.tonight],
  })
  const [typed, setTyped] = useState<Partial<Record<'holidayPercent' | 'ramadanPercent', string>>>({})
  const now = settings.data
  if (!now || !can('purchasing.approve_order')) return null
  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-2 print:hidden">
      {(['holidayPercent', 'ramadanPercent'] as const).map((key) => (
        <TextField
          key={key}
          label={t(`tonight.${key}`)}
          hint={t('tonight.percent_hint')}
          dir="ltr"
          inputMode="numeric"
          value={typed[key] ?? String(now[key])}
          onChange={(e) => setTyped({ ...typed, [key]: e.target.value.replace(/[^\d-]/g, '') })}
          onBlur={() => {
            const next = Math.min(300, Math.max(-90, Number(typed[key] ?? now[key]) || 0))
            setTyped({ ...typed, [key]: undefined })
            if (next !== now[key]) save.mutate({ body: { [key]: next } })
          }}
        />
      ))}
    </div>
  )
}

function Order({ order, title }: { order: TonightOrder; title: string }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('purchasing')
  const { can } = useSession()
  const supplierId = order.supplier?.id
  const sending = useSending()
  const [changed, setChanged] = useState(false)
  const [kept, setKept] = useState<PurchaseOrder | null>(null)
  const save = useAction(purchasingApi.createOrder, {
    refreshes: [purchasingApi.tonight, purchasingApi.orders, purchasingApi.suggestions],
    onDone: (made) => {
      sending.answered()
      if (made.again && changed) setKept(made)
    },
  })
  const priced = order.lines.every((l) => l.priceFils > 0)
  const send = (another = false) => {
    if (!supplierId) return
    const said = {
      supplierId,
      expectedOn: order.arrivesOn,
      note: null,
      lines: order.lines.map(({ ingredientId, packName, packQty, packs, priceFils }) => ({
        ingredientId,
        packName,
        packQty,
        packs,
        priceFils,
      })),
    }
    const form = sending.form(said)
    setChanged(form.changed)
    save.mutate({ body: { ...said, sendingKey: form.key, seenKeys: seenKeys(), another } })
  }
  return (
    <Card title={title}>
      <p className="text-sm text-ink-soft">
        {t('tonight.window', { arrives: format.date(order.arrivesOn), until: format.date(order.until) })}
      </p>
      {(order.ramadan || order.holidays.length > 0) && (
        <p role="status" className="font-medium">
          {[
            ...new Set(order.holidays.map((h) => name(h))),
            ...(order.ramadan ? [t('tonight.ramadan')] : []),
          ].join(' · ')}
        </p>
      )}
      <ul className="my-3 grid gap-3">
        {order.lines.map((l) => (
          <li key={l.ingredientId} className="grid gap-0.5">
            <span className="flex flex-wrap justify-between gap-x-3">
              <span className="font-medium">{name(l)}</span>
              <bdi className="num font-medium">
                {t('orders.packs', { count: format.number(l.packs / 1_000), pack: l.packName })}
              </bdi>
            </span>
            <Why line={l} />
          </li>
        ))}
      </ul>
      {order.shortOfMinimumFils > 0 && (
        <p className="mb-2 text-sm text-warn">
          {t('tonight.short_of_minimum', { amount: format.money(order.shortOfMinimumFils) })}
        </p>
      )}
      <SavedLately
        error={save.error}
        busy={save.isPending}
        onAnother={() => send(true)}
        onSame={(key) => {
          markSeen(key)
          save.reset()
          sending.done()
        }}
      />
      {save.error && save.error.code !== 'saved_lately' && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      {kept ? (
        <AlreadySaved
          title={t('orders.already', { number: kept.number })}
          lines={kept.lines.map(
            (l) =>
              `${t('orders.packs', { count: l.packs / 1_000, pack: l.packName })}: ${name({ name: l.ingredientName, nameAr: l.ingredientNameAr })}`,
          )}
        />
      ) : save.isSuccess ? (
        <p role="status" className="flex flex-wrap items-center gap-3">
          {save.data.again
            ? t('common:saved_before', { time: format.dateTime(save.data.createdAt) })
            : t(save.data.status === 'awaiting_approval' ? 'orders.waiting' : 'tonight.made')}
          <LinkButton size="sm" variant="secondary" to="/purchasing/orders">
            {t('orders.title')}
          </LinkButton>
        </p>
      ) : (
        can('purchasing.order') &&
        supplierId &&
        priced && (
          <Button busy={save.isPending} onClick={() => send()}>
            {t('orders.save', { amount: format.money(order.totalFils) })}
          </Button>
        )
      )}
    </Card>
  )
}

/** The figures the quantity came from, in words. */
function Why({ line }: { line: Line }) {
  const t = useT('purchasing')
  const format = useFormat()
  const { why, baseUnit } = line
  // Nobody counts part of a bottle or a bun.
  const qty = (n: number) => format.qty(baseUnit === 'pc' ? Math.ceil(n / 1_000) * 1_000 : n, baseUnit)
  return (
    <span className="text-sm text-ink-soft">
      {why.weeks > 0
        ? t('tonight.usual', { qty: qty(why.usualQty), weeks: why.weeks })
        : why.usualQty > 0
          ? t('tonight.usual_new', { qty: qty(why.usualQty) })
          : t('tonight.no_history')}{' '}
      {why.extraQty > 0 && `${t('tonight.extra', { qty: qty(why.extraQty), guests: why.extraGuests })} `}
      {why.eventQty > 0 && `${t('tonight.events', { qty: qty(why.eventQty) })} `}
      {why.seasonQty !== 0 &&
        `${t(why.seasonQty > 0 ? 'tonight.season_more' : 'tonight.season_less', { qty: qty(Math.abs(why.seasonQty)) })} `}
      {t('tonight.have', { have: qty(why.haveQty) })}
      {why.onOrderQty > 0 && ` ${t('tonight.on_order', { qty: qty(why.onOrderQty) })}`}
      {why.keepQty > 0 && ` ${t('tonight.keep', { qty: qty(why.keepQty) })}`}
      {why.toppedUpPacks > 0 &&
        ` ${t('tonight.topped_up', { count: format.number(why.toppedUpPacks / 1_000) })}`}
    </span>
  )
}
