import { type CatalogSettings, catalogApi, type StockFollowRow } from '@mubinflow/contracts'
import { useState } from 'react'
import { Link } from 'react-router'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  CheckboxField,
  EmptyState,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
} from '@/shared/ui'

export const stockRefreshes = [catalogApi.availability, catalogApi.stockFollow, catalogApi.getSettings]

/** Why stock took something off: what there is least of, how much is left and since when. */
export function useStockReason() {
  const t = useT('catalog')
  const name = useLocalName()
  const format = useFormat()
  return (row: StockFollowRow) => {
    if (!row.short) return null
    const about = {
      name: name(row.short),
      qty: format.qty(row.short.qty, row.short.baseUnit as 'g' | 'ml' | 'pc'),
    }
    return row.since
      ? t('stockFollow.left_since', { ...about, time: format.dateTime(row.since) })
      : t('stockFollow.left', about)
  }
}

/** What needs a person: dishes stock wants off, ones kept against stock, and figures to count. */
export function StockList() {
  const t = useT('catalog')
  const name = useLocalName()
  const reason = useStockReason()
  const errorText = useErrorText('catalog')
  const rows = useApi(catalogApi.stockFollow, { live: ['catalog'] })
  const answer = useAction(catalogApi.answerStockFollow, { refreshes: stockRefreshes })
  const shown = (rows.data ?? []).filter((r) => r.out || r.asked || r.kept || r.countNeeded)
  if (shown.length === 0) return <EmptyState title={t('stockFollow.empty')} />
  const order = (r: StockFollowRow) => (r.asked ? 0 : r.out ? 1 : 2)
  return (
    <div className="grid gap-3">
      {answer.error && (
        <p role="alert" className="text-danger">
          {errorText(answer.error)}
        </p>
      )}
      <ul className="grid gap-3 sm:grid-cols-2">
        {shown
          .toSorted((a, b) => order(a) - order(b))
          .map((row) => {
            const target = row.itemId ? { itemId: row.itemId } : { optionId: row.optionId }
            return (
              <li
                key={row.itemId ?? row.optionId}
                aria-label={name(row)}
                className="grid gap-2 rounded-card border border-line bg-surface p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-lg font-semibold">{name(row)}</span>
                  <Badge tone={row.asked || row.out ? 'warn' : 'info'}>
                    {t(
                      row.asked
                        ? 'stockFollow.asked'
                        : row.out
                          ? 'soldOut.by_stock'
                          : row.kept
                            ? 'stockFollow.kept'
                            : 'stockFollow.count_needed',
                    )}
                  </Badge>
                </div>
                {(row.out || row.asked || row.kept) && <p>{reason(row)}</p>}
                {row.countNeeded && (
                  <Link to="/stock/count" className="justify-self-start underline">
                    {t('stockFollow.count')}
                  </Link>
                )}
                <div className="flex gap-2">
                  {row.asked && (
                    <Button size="lg" onClick={() => answer.mutate({ body: { ...target, out: true } })}>
                      {t('stockFollow.take_off')}
                    </Button>
                  )}
                  {(row.out || row.asked) && (
                    <Button
                      size="lg"
                      variant="secondary"
                      onClick={() => answer.mutate({ body: { ...target, out: false } })}
                    >
                      {t('stockFollow.we_have_it')}
                    </Button>
                  )}
                </div>
              </li>
            )
          })}
      </ul>
    </div>
  )
}

/** The switch of the branch and how it behaves. */
export function StockSettings() {
  const t = useT('catalog')
  const settings = useApi(catalogApi.getSettings, { live: ['catalog'] })
  const save = useAction(catalogApi.saveSettings, { refreshes: stockRefreshes })
  const [reserve, setReserve] = useState<string | null>(null)
  const errorText = useErrorText('catalog')
  const now = settings.data
  if (!now) return null
  const put = (change: Partial<CatalogSettings>) => save.mutate({ body: { ...now, ...change } })
  return (
    <div className="grid gap-3 rounded-card border border-line bg-surface px-4 py-3">
      <Toggle
        label={t('soldOut.auto')}
        hint={t('soldOut.auto_hint')}
        checked={now.autoSoldOut}
        onChange={(autoSoldOut) => put({ autoSoldOut })}
      />
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      {now.autoSoldOut && (
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label={t('stockFollow.show')}
            value={now.show}
            onChange={(e) => put({ show: e.target.value as CatalogSettings['show'] })}
            options={(['sold_out', 'hide'] as const).map((v) => ({
              value: v,
              label: t(`stockFollow.show.${v}`),
            }))}
          />
          <TextField
            label={t('stockFollow.reserve')}
            inputMode="numeric"
            dir="ltr"
            value={reserve ?? String(now.reserve)}
            onChange={(e) => setReserve(e.target.value.replace(/\D/g, ''))}
            onBlur={() => {
              const next = Math.min(100, Math.max(1, Number(reserve ?? now.reserve) || 1))
              setReserve(null)
              if (next !== now.reserve) put({ reserve: next })
            }}
          />
          <CheckboxField
            label={t('stockFollow.ask_first')}
            checked={now.askFirst}
            onChange={(askFirst) => put({ askFirst })}
          />
          <CheckboxField
            label={t('stockFollow.packaging')}
            checked={now.packaging}
            onChange={(packaging) => put({ packaging })}
          />
        </div>
      )}
    </div>
  )
}
