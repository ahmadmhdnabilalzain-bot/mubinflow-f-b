import { purchasingApi, type TonightOrder } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  EmptyState,
  ExportButton,
  LinkButton,
  PageHeader,
  PrintButton,
  QueryView,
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
    </>
  )
}

function Order({ order, title }: { order: TonightOrder; title: string }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('purchasing')
  const { can } = useSession()
  const save = useAction(purchasingApi.createOrder, {
    refreshes: [purchasingApi.tonight, purchasingApi.orders, purchasingApi.suggestions],
  })
  const supplierId = order.supplier?.id
  const priced = order.lines.every((l) => l.priceFils > 0)
  return (
    <Card title={title}>
      <p className="text-sm text-ink-soft">
        {t('tonight.window', { arrives: format.date(order.arrivesOn), until: format.date(order.until) })}
      </p>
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
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      {save.isSuccess ? (
        <p role="status" className="flex flex-wrap items-center gap-3">
          {t(save.data.status === 'awaiting_approval' ? 'orders.waiting' : 'tonight.made')}
          <LinkButton size="sm" variant="secondary" to="/purchasing/orders">
            {t('orders.title')}
          </LinkButton>
        </p>
      ) : (
        can('purchasing.order') &&
        supplierId &&
        priced && (
          <Button
            busy={save.isPending}
            onClick={() =>
              save.mutate({
                body: {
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
                },
              })
            }
          >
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
      {t('tonight.have', { have: qty(why.haveQty) })}
      {why.onOrderQty > 0 && ` ${t('tonight.on_order', { qty: qty(why.onOrderQty) })}`}
      {why.keepQty > 0 && ` ${t('tonight.keep', { qty: qty(why.keepQty) })}`}
      {why.toppedUpPacks > 0 &&
        ` ${t('tonight.topped_up', { count: format.number(why.toppedUpPacks / 1_000) })}`}
    </span>
  )
}
