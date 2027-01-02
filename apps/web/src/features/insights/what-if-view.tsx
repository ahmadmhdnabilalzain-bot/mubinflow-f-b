import { insightsApi, type WhatIfResult } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { EmptyState, QueryView, SelectField, Table, TextField } from '@/shared/ui'

type Dish = WhatIfResult['dishes'][number]

const NONE = ''
const ALL = 'all'

/** "10" or "-5.5" percent in basis points. Nothing for an empty or half typed field. */
const changeOf = (text: string) => {
  const value = Number(text)
  return text.trim() !== '' && Number.isFinite(value) && value >= -90 && value <= 300
    ? Math.round(value * 100)
    : null
}

function useChange(initial = NONE) {
  const [id, setId] = useState(initial)
  const [percent, setPercent] = useState('')
  const changeBp = changeOf(percent)
  return { id, setId, percent, setPercent, changeBp: id && changeBp ? changeBp : null }
}

/** Tries a change against what sold in the last four weeks. Nothing is saved. */
export function WhatIfView() {
  const t = useT('insights')
  const localName = useLocalName()
  const format = useFormat()
  const { me } = useSession()
  const [branchId, setBranchId] = useState('')
  const ingredient = useChange()
  const portion = useChange()
  const price = useChange()
  const query = useApi(insightsApi.whatIf, {
    query: {
      ...(branchId ? { branchId } : {}),
      ...(ingredient.changeBp ? { ingredientId: ingredient.id, ingredientBp: ingredient.changeBp } : {}),
      ...(portion.changeBp ? { portionId: portion.id, portionBp: portion.changeBp } : {}),
      ...(price.changeBp
        ? { priceBp: price.changeBp, ...(price.id === ALL ? {} : { priceId: price.id }) }
        : {}),
    },
    keepPrevious: true,
  })
  const signed = (fils: number) => `${fils > 0 ? '+' : ''}${format.money(fils)}`

  const change = (
    label: string,
    state: ReturnType<typeof useChange>,
    choices: { value: string; label: string }[],
  ) => (
    <fieldset className="grid gap-2 rounded-card border border-line bg-surface p-4">
      <legend className="px-1 font-semibold">{label}</legend>
      <SelectField
        label={t('what_if.which')}
        value={state.id}
        onChange={(e) => state.setId(e.target.value)}
        options={[{ value: NONE, label: t('what_if.none') }, ...choices]}
      />
      <TextField
        type="number"
        inputMode="decimal"
        label={t('what_if.percent')}
        value={state.percent}
        onChange={(e) => state.setPercent(e.target.value)}
      />
    </fieldset>
  )

  return (
    <QueryView query={query}>
      {(data) => {
        const dishes = data.dishes.map((d) => ({ value: d.id, label: localName(d) }))
        return (
          <div className="grid gap-4">
            {me.branches.length > 1 && (
              <div className="w-52">
                <SelectField
                  label={t('common:branch')}
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  options={[
                    { value: NONE, label: t('what_if.all_branches') },
                    ...me.branches.map((b) => ({ value: b.id, label: localName(b) })),
                  ]}
                />
              </div>
            )}
            {data.dishes.length === 0 ? (
              <EmptyState title={t('demand.not_enough')} body={t('what_if.empty')} />
            ) : (
              <>
                <div className="grid gap-3 md:grid-cols-3">
                  {change(
                    t('what_if.supplier'),
                    ingredient,
                    data.ingredients.map((i) => ({ value: i.id, label: localName(i) })),
                  )}
                  {change(t('what_if.portion'), portion, dishes)}
                  {change(t('what_if.price'), price, [
                    { value: ALL, label: t('what_if.all_dishes') },
                    ...dishes,
                  ])}
                </div>
                <div className="rounded-card border border-line bg-surface p-4" data-testid="what-if-total">
                  <p className="text-ink-soft">{t('what_if.change', { days: data.days })}</p>
                  <p className="text-2xl font-semibold num">{signed(data.total.changeFils)}</p>
                  <p className="text-ink-soft">
                    {t('what_if.totals', {
                      sales: format.money(data.total.salesFils),
                      salesIf: format.money(data.total.salesIfFils),
                      cost: format.money(data.total.costFils),
                      costIf: format.money(data.total.costIfFils),
                    })}
                  </p>
                </div>
                <ul className="grid gap-1 text-ink-soft">
                  <li>{t('what_if.basis', { days: data.days, count: data.tradingDays })}</li>
                  {!data.enough && <li>{t('what_if.rough', { count: data.needed })}</li>}
                  {data.withoutRecipe > 0 && <li>{t('what_if.no_recipe', { count: data.withoutRecipe })}</li>}
                  {data.dishes.some((d) => d.incomplete) && <li>{t('what_if.incomplete')}</li>}
                </ul>
                <Table
                  caption={t('report.what_if')}
                  rows={data.dishes}
                  rowKey={(d: Dish) => d.id}
                  columns={[
                    { key: 'dish', header: t('demand.dish'), cell: (d) => localName(d) },
                    {
                      key: 'price',
                      header: t('what_if.sells_at'),
                      align: 'end',
                      optional: true,
                      cell: (d) => <span className="num">{format.money(d.priceIfFils)}</span>,
                    },
                    {
                      key: 'cost',
                      header: t('what_if.costs'),
                      align: 'end',
                      optional: true,
                      cell: (d) => <span className="num">{format.money(d.costIfFils)}</span>,
                    },
                    {
                      key: 'margin',
                      header: t('what_if.margin'),
                      align: 'end',
                      cell: (d) => (
                        <span className="num">
                          {d.marginBp === d.marginIfBp
                            ? format.percent(d.marginBp)
                            : t('what_if.from_to', {
                                from: format.percent(d.marginBp),
                                to: format.percent(d.marginIfBp),
                              })}
                        </span>
                      ),
                    },
                    {
                      key: 'change',
                      header: t('what_if.difference'),
                      align: 'end',
                      cell: (d) => <span className="font-semibold num">{signed(d.changeFils)}</span>,
                    },
                  ]}
                />
              </>
            )}
          </div>
        )
      }}
    </QueryView>
  )
}
