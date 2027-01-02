import { type StockRow, stockApi, type YieldBook } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, QueryView, TextField, useErrorText, useToast } from '@/shared/ui'
import { QtyField, unitPrice, useUnits } from './units'

/** Weigh what goes in and what comes out usable; put the share into the cost of every dish with one press. */
export function YieldTest({ item }: { item: StockRow }) {
  const book = useApi(stockApi.yieldBook, { params: { id: item.id }, live: ['stock'] })
  return <QueryView query={book}>{(data) => <Book item={item} data={data} />}</QueryView>
}

const percent = (bp: number) => `${Math.round(bp / 10) / 10}%`

function Book({ item, data }: { item: StockRow; data: YieldBook }) {
  const t = useT('stock')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('stock')
  const { can } = useSession()
  const units = useUnits()(item)
  const [inQty, setIn] = useState<number | null>(null)
  const [outQty, setOut] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [form, setForm] = useState(() => newId())
  const onError = (e: unknown) => toast('error', errorText(e))
  const refreshes = [stockApi.yieldBook, stockApi.detail, stockApi.list]
  const record = useAction(stockApi.recordYield, {
    refreshes,
    onDone: () => {
      setIn(null)
      setOut(null)
      setNote('')
      setForm(newId())
      toast('done', t('yield.saved'))
    },
  })
  const apply = useAction(stockApi.applyYield, { refreshes, onDone: () => toast('done', t('yield.applied')) })
  const cost = (micro: number | null) =>
    micro === null ? '' : t(`per.${item.baseUnit}`, { amount: format.money(unitPrice(micro, item.baseUnit)) })
  const differs = data.suggestedBp !== null && data.suggestedBp !== data.usableBp
  return (
    <div className="grid gap-4">
      <p className="text-lg font-semibold">
        {t('yield.now', { share: percent(data.usableBp) })}
        {data.usableCostMicro !== null && (
          <span className="block text-base font-normal text-ink-soft">
            {t('yield.cost', { cost: cost(data.usableCostMicro) })}
          </span>
        )}
      </p>
      {differs && (
        <div className="grid gap-2 rounded-card border border-line bg-sunken p-3">
          <p className="font-semibold">{t('yield.shows', { share: percent(data.suggestedBp as number) })}</p>
          {data.suggestedCostMicro !== null && (
            <p>{t('yield.cost', { cost: cost(data.suggestedCostMicro) })}</p>
          )}
          {can('stock.recipes') && (
            <Button
              size="lg"
              busy={apply.isPending}
              onClick={() =>
                apply.mutate(
                  { params: { id: item.id }, body: { usableBp: data.suggestedBp as number } },
                  { onError },
                )
              }
            >
              {t('yield.use')}
            </Button>
          )}
        </div>
      )}
      {can('stock.waste') && (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (inQty && outQty) {
              record.mutate(
                { params: { id: item.id }, body: { inQty, outQty, note, sendingKey: form } },
                { onError },
              )
            }
          }}
        >
          <QtyField
            key={`in-${form}`}
            label={t('yield.in')}
            value={inQty}
            onChange={setIn}
            units={units}
            large
          />
          <QtyField
            key={`out-${form}`}
            label={t('yield.out')}
            value={outQty}
            onChange={setOut}
            units={units}
            large
          />
          <TextField label={t('yield.note')} value={note} onChange={(e) => setNote(e.target.value)} />
          <Button type="submit" size="lg" busy={record.isPending} disabled={!inQty || !outQty}>
            {t('yield.keep')}
          </Button>
        </form>
      )}
      {data.tests.length > 0 && (
        <ul className="divide-y divide-line">
          {data.tests.map((test) => (
            <li key={test.id} className="flex flex-wrap justify-between gap-3 py-2">
              <span>
                <bdi>
                  {format.qty(test.inQty, item.baseUnit)} → {format.qty(test.outQty, item.baseUnit)}
                </bdi>
                <span className="block text-sm text-ink-soft">
                  {format.dateTime(test.at)} · {test.byName}
                  {test.note && ` · ${test.note}`}
                </span>
              </span>
              <span className="font-semibold num">{percent(test.usableBp)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
