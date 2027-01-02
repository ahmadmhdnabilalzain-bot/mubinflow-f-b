import { type Bag, identityApi, packingApi } from '@mubinflow/contracts'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, QueryView } from '@/shared/ui'

/** One column for each brand the kitchen cooks for: what is still to be made and packed under its name. */
export default function BrandsPage() {
  const t = useT('segments')
  const bags = useApi(packingApi.bags, { live: ['segments'], every: 30_000 })
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('brands.title')} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <QueryView query={bags}>{(rows) => <Board bags={rows} />}</QueryView>
      </div>
    </div>
  )
}

function Board({ bags }: { bags: Bag[] }) {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const me = useApi(identityApi.me)
  const open = bags.filter((b) => b.status === 'packing')
  const brands = [
    ...new Set([
      ...(me.data?.brands.map((b) => b.name) ?? []),
      ...open.flatMap((b) => b.lines.map((l) => l.brand ?? '')),
    ]),
  ].filter(Boolean)
  if (brands.length === 0) return <EmptyState title={t('packing.none')} />
  return (
    <div className="grid content-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {brands.map((brand) => {
        const orders = open
          .map((bag) => ({ bag, lines: bag.lines.filter((l) => l.brand === brand && !l.checked) }))
          .filter((o) => o.lines.length > 0)
        const shown = me.data?.brands.find((b) => b.name === brand)
        return (
          <section key={brand} aria-label={brand} className="grid content-start gap-2">
            <h2 className="flex items-baseline justify-between gap-2 border-b-2 border-brand pb-1 text-xl font-bold">
              <bdi>{shown ? name(shown) : brand}</bdi>
              <span className="text-base font-medium text-ink-soft">
                {t('brands.orders', { count: orders.length })}
              </span>
            </h2>
            {orders.length === 0 && <p className="text-ink-soft">{t('brands.clear')}</p>}
            {orders.map(({ bag, lines }) => (
              <div key={bag.id} className="rounded-card border border-line bg-surface p-3">
                <p className="font-semibold">
                  #{bag.orderNumber}{' '}
                  <span className="font-normal text-ink-soft">{format.time(bag.createdAt)}</span>
                </p>
                <ul>
                  {lines.map((l) => (
                    <li key={l.lineId} className="text-lg">
                      {format.number(l.qty / 1_000)} × <bdi>{name(l)}</bdi>
                      {l.options && (
                        <span className="block text-base text-ink-soft">
                          {name({ name: l.options, nameAr: l.optionsAr })}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}
