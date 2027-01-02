import { bakeryApi, catalogApi, SCALES, type SellableItem } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { CountField } from '@/features/segments/common.tsx'
import { useQuantity } from '@/features/segments/quantity.ts'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Button, EmptyState, QueryView, SelectField, useErrorText, useToast } from '@/shared/ui'

interface Line {
  key: string
  item: SellableItem
  grams: number
}

export default function WeighPage() {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const quantity = useQuantity()
  const toast = useToast()
  const errorText = useErrorText('segments')
  const navigate = useNavigate()
  const may = useSession().can('segments.setup')
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'counter' }, live: ['catalog'] })
  const scale = useApi(bakeryApi.scale, { every: 1_500 })
  const saveScale = useAction(bakeryApi.saveScale, { refreshes: [bakeryApi.scale] })
  const sell = useAction(bakeryApi.weighAndSell)
  const [picked, setPicked] = useState<SellableItem | null>(null)
  const [typed, setTyped] = useState<number | null>(null)
  const [basket, setBasket] = useState<Line[]>([])
  const grams = typed ?? scale.data?.grams ?? null
  const price = (item: SellableItem, g: number) => Math.round(((item.priceFils ?? 0) * g) / 1_000)
  const add = () => {
    if (!picked || !grams) return
    setBasket((all) => [...all, { key: newId(), item: picked, grams }])
    setPicked(null)
    setTyped(null)
  }
  const pay = () =>
    sell.mutate(
      { body: { lines: basket.map((l) => ({ menuItemId: l.item.id, qty: l.grams * 1_000 })) } },
      { onSuccess: (r) => navigate(`/pos/pay/${r.checkId}`), onError: (e) => toast('error', errorText(e)) },
    )
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('weigh.title')} />
      <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-3 sm:p-4 lg:grid-cols-[1fr_24rem]">
        <QueryView query={menu}>
          {(data) => {
            const items = data.items.filter((i) => i.soldBy === 'weight')
            return items.length === 0 ? (
              <EmptyState title={t('weigh.none')} body={t('weigh.none_body')} />
            ) : (
              <ul className="grid content-start gap-2 [grid-template-columns:repeat(auto-fill,minmax(10rem,1fr))]">
                {items.map((i) => (
                  <li key={i.id}>
                    <button
                      type="button"
                      aria-pressed={picked?.id === i.id}
                      disabled={i.soldOut}
                      onClick={() => setPicked(i)}
                      className={cx(
                        'grid min-h-24 w-full content-center gap-1 rounded-card border-2 p-3 text-start disabled:opacity-40',
                        picked?.id === i.id ? 'border-brand bg-brand-soft' : 'border-line bg-surface',
                      )}
                    >
                      <span className="text-lg font-semibold">{name(i)}</span>
                      <span className="text-ink-soft">
                        {t('weigh.per_kilo', { amount: format.money(i.priceFils ?? 0) })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          }}
        </QueryView>
        <section className="grid content-start gap-3">
          {picked && (
            <div className="grid gap-3 rounded-card border border-line bg-surface p-4">
              <p className="text-lg font-semibold">{name(picked)}</p>
              <CountField
                size="lg"
                label={t('weigh.grams')}
                hint={
                  scale.data?.grams != null && typed === null
                    ? t('weigh.from_scale', { count: scale.data.grams })
                    : undefined
                }
                value={typed}
                onChange={setTyped}
              />
              <p className="text-3xl font-bold num" role="status">
                {grams ? format.money(price(picked, grams)) : ''}
              </p>
              <Button size="lg" disabled={!grams} onClick={add}>
                {t('weigh.add')}
              </Button>
            </div>
          )}
          {basket.length > 0 && (
            <div className="grid gap-2 rounded-card border border-line bg-surface p-4">
              <ul>
                {basket.map((l, i) => (
                  <li key={l.key} className="flex items-center justify-between gap-2">
                    <span>
                      {quantity({ qty: l.grams * 1_000, byWeight: true })} · {name(l.item)}
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="num">{format.money(price(l.item, l.grams))}</span>
                      <Button
                        size="lg"
                        variant="quiet"
                        onClick={() => setBasket((all) => all.filter((_, j) => j !== i))}
                      >
                        {t('catering.remove_line')}
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
              <Button size="lg" busy={sell.isPending} onClick={pay}>
                {t('weigh.take_payment')}
              </Button>
            </div>
          )}
          {may && scale.data && (
            <SelectField
              label={t('weigh.scale')}
              hint={t('weigh.scale_hint')}
              value={scale.data.kind}
              onChange={(e) =>
                saveScale.mutate(
                  { body: { kind: e.target.value as 'none' } },
                  { onError: (err) => toast('error', errorText(err)) },
                )
              }
              options={SCALES.filter((k) => k !== 'test' || scale.data.testAvailable).map((k) => ({
                value: k,
                label: t(`weigh.scale.${k}`),
              }))}
            />
          )}
        </section>
      </div>
    </div>
  )
}
