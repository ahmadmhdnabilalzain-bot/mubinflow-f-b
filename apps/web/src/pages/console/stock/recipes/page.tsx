import { type CostingMethodInput, type CostingSettings, type DishCost, stockApi } from '@mubinflow/contracts'
import { SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { RecipeEditor } from '@/features/stock/recipe-editor'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Stat,
  Table,
  Tabs,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function RecipesPage() {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const [search, setSearch] = useSearchParams()
  const [costing, setCosting] = useState(false)
  const [text, setText] = useState('')
  const dishes = useApi(stockApi.dishes, { live: ['stock'] })
  const settings = useApi(stockApi.costing, { live: ['stock'] })
  const open = dishes.data?.find((d) => d.menuItemId === search.get('dish'))
  const target = settings.data?.targetCostBp ?? 3_000
  const over = (d: DishCost) => (d.costBp ?? 0) > target
  const money = (v: number | null) => (v === null ? '' : format.money(v))
  return (
    <>
      <PageHeader
        title={t('recipes.title')}
        intro={t('recipes.intro')}
        actions={
          <>
            {can('stock.recipes') && (
              <Button
                variant="secondary"
                icon={<SlidersHorizontal className="size-4" aria-hidden />}
                onClick={() => setCosting(true)}
              >
                {t('costing.button')}
              </Button>
            )}
            <ExportButton
              fileName="dish-costs"
              rows={dishes.data ?? []}
              columns={[
                { header: t('recipes.dish'), value: name },
                { header: t('recipes.price'), kind: 'money', value: (d) => d.priceFils },
                { header: t('recipes.cost'), kind: 'money', value: (d) => (d.hasRecipe ? d.costFils : null) },
                {
                  header: t('recipes.cost_percent'),
                  kind: 'number',
                  value: (d) => (d.costBp === null ? null : d.costBp / 100),
                },
                { header: t('recipes.margin'), kind: 'money', value: (d) => d.marginFils },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <QueryView query={dishes}>
        {(all) => {
          if (all.length === 0)
            return <EmptyState title={t('recipes.empty')} body={t('recipes.empty_body')} />
          const costed = all.filter((d) => d.costBp !== null)
          return (
            <>
              {all.some((d) => d.example) && (
                <p className="mb-4 rounded-control bg-warn-soft p-3 text-warn">{t('recipes.example_note')}</p>
              )}
              <div className="mb-5 grid gap-3 sm:grid-cols-3">
                <Stat
                  label={t('recipes.with_recipe')}
                  value={t('recipes.of', { count: costed.length, total: all.length })}
                />
                <Stat
                  label={t('recipes.average')}
                  value={
                    costed.length
                      ? format.percent(
                          Math.round(costed.reduce((s, d) => s + (d.costBp ?? 0), 0) / costed.length),
                        )
                      : '–'
                  }
                  note={t('recipes.target', { percent: format.percent(target) })}
                />
                <Stat label={t('recipes.over')} value={costed.filter(over).length} />
              </div>
              <TextField
                className="mb-4 sm:w-64"
                label={t('common:search')}
                hideLabel
                placeholder={t('common:search')}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <Table
                caption={t('recipes.title')}
                rows={all.filter((d) =>
                  `${d.name} ${d.nameAr ?? ''}`.toLowerCase().includes(text.toLowerCase()),
                )}
                rowKey={(d) => d.menuItemId}
                onOpen={(d) => setSearch({ dish: d.menuItemId })}
                columns={[
                  {
                    key: 'dish',
                    header: t('recipes.dish'),
                    cell: (d) => (
                      <span className="grid gap-1">
                        <span>{name(d)}</span>
                        <span className="flex flex-wrap gap-1">
                          {!d.hasRecipe && <Badge>{t('recipes.none')}</Badge>}
                          {d.incomplete && <Badge tone="warn">{t('recipes.no_price')}</Badge>}
                          {d.example && <Badge tone="warn">{t('recipes.example')}</Badge>}
                          {d.unmarkedAllergens.length > 0 && (
                            <Badge tone="danger">
                              {t('recipes.unmarked', {
                                allergens: d.unmarkedAllergens
                                  .map((a) => t(`catalog:allergen.${a}`))
                                  .join(t('list.comma')),
                              })}
                            </Badge>
                          )}
                        </span>
                      </span>
                    ),
                  },
                  {
                    key: 'price',
                    header: t('recipes.price'),
                    align: 'end',
                    optional: true,
                    cell: (d) => money(d.priceFils),
                  },
                  {
                    key: 'cost',
                    header: t('recipes.cost'),
                    align: 'end',
                    cell: (d) => (d.hasRecipe ? money(d.costFils) : ''),
                  },
                  {
                    key: 'pct',
                    header: t('recipes.cost_percent'),
                    align: 'end',
                    cell: (d) =>
                      d.costBp === null ? (
                        ''
                      ) : (
                        <Badge tone={over(d) ? 'warn' : 'good'}>{format.percent(d.costBp)}</Badge>
                      ),
                  },
                  {
                    key: 'margin',
                    header: t('recipes.margin'),
                    align: 'end',
                    optional: true,
                    cell: (d) => money(d.marginFils),
                  },
                  {
                    key: 'suggested',
                    header: t('recipes.suggested'),
                    align: 'end',
                    optional: true,
                    cell: (d) => (over(d) ? money(d.suggestedPriceFils) : ''),
                  },
                ]}
              />
              <p className="mt-3 text-sm text-ink-soft">{t('recipes.note')}</p>
            </>
          )
        }}
      </QueryView>
      {open && <Dish dish={open} onClose={() => setSearch({})} />}
      {costing && settings.data && <Costing settings={settings.data} onClose={() => setCosting(false)} />}
    </>
  )
}

function Dish({ dish, onClose }: { dish: DishCost; onClose: () => void }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const [tab, setTab] = useState('dish')
  return (
    <Dialog open onClose={onClose} kind="panel" title={name(dish)}>
      {dish.hasRecipe && (
        <dl className="mb-5 grid grid-cols-2 gap-2 rounded-card bg-sunken p-4 sm:grid-cols-4">
          {[
            [t('recipes.price'), format.money(dish.priceFils)],
            [t('recipes.cost'), format.money(dish.costFils)],
            [t('recipes.margin'), dish.marginFils === null ? '–' : format.money(dish.marginFils)],
            [
              t('recipes.suggested'),
              dish.suggestedPriceFils === null ? '–' : format.money(dish.suggestedPriceFils),
            ],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-ink-soft">{label}</dt>
              <dd className="font-semibold num">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          {
            key: 'dish',
            label: t('recipes.portion'),
            content: <RecipeEditor kind="item" id={dish.menuItemId} />,
          },
          ...dish.options.map((o) => ({
            key: o.id,
            label: o.hasRecipe ? `${name(o)} ✓` : name(o),
            content: <RecipeEditor kind="option" id={o.id} />,
          })),
        ]}
      />
    </Dialog>
  )
}

function Costing({ settings, onClose }: { settings: CostingSettings; onClose: () => void }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('stock')
  const [kind, setKind] = useState(settings.method.kind)
  const [target, setTarget] = useState(String(settings.targetCostBp / 100))
  const [rise, setRise] = useState(String(settings.alertRiseBp / 100))
  const [billRise, setBillRise] = useState(String(settings.billRiseBp / 100))
  const [belowZero, setBelowZero] = useState(settings.belowZero)
  const method: CostingMethodInput =
    kind === 'average_of_last' ? { kind, bills: 3, weighting: 'weighted' } : { kind }
  const preview = useAction(stockApi.previewCosting)
  const save = useAction(stockApi.saveCosting, {
    refreshes: [stockApi.dishes, stockApi.costing, stockApi.list],
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  const bp = (text: string, fallback: number) => Math.round(Number(text) * 100) || fallback
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('costing.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={save.isPending}
            onClick={() =>
              save.mutate({
                body: {
                  method,
                  targetCostBp: bp(target, 3_000),
                  alertRiseBp: bp(rise, 500),
                  billRiseBp: bp(billRise, 1_000),
                  belowZero,
                },
              })
            }
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <SelectField
          label={t('costing.method')}
          hint={t(`costing.hint.${kind}`)}
          value={kind}
          onChange={(e) => {
            const next = e.target.value as CostingMethodInput['kind']
            setKind(next)
            preview.mutate({
              body: {
                method:
                  next === 'average_of_last'
                    ? { kind: next, bills: 3, weighting: 'weighted' }
                    : { kind: next },
              },
            })
          }}
          options={(['last_bill', 'average_of_last', 'weighted_average'] as const).map((m) => ({
            value: m,
            label: t(`costing.${m}`),
          }))}
        />
        {preview.data && (
          <div className="max-h-52 overflow-y-auto rounded-card border border-line p-3">
            <p className="mb-2 font-medium">{t('costing.effect')}</p>
            {preview.data.length === 0 && <p className="text-ink-soft">{t('costing.no_dishes')}</p>}
            <ul className="grid gap-1">
              {preview.data.map((d) => (
                <li key={d.menuItemId} className="flex justify-between gap-3">
                  <span>{name(d)}</span>
                  <span className="num">
                    {format.amount(d.beforeFils)}{' '}
                    <span aria-hidden className="inline-block rtl:-scale-x-100">
                      →
                    </span>{' '}
                    {format.money(d.afterFils)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t('costing.target')}
            inputMode="decimal"
            dir="ltr"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
          <TextField
            label={t('costing.rise')}
            inputMode="decimal"
            dir="ltr"
            value={rise}
            onChange={(e) => setRise(e.target.value)}
          />
          <TextField
            label={t('costing.bill_rise')}
            inputMode="decimal"
            dir="ltr"
            value={billRise}
            onChange={(e) => setBillRise(e.target.value)}
          />
        </div>
        <SelectField
          label={t('costing.below_zero')}
          value={belowZero}
          onChange={(e) => setBelowZero(e.target.value as 'allow' | 'refuse')}
          options={(['allow', 'refuse'] as const).map((v) => ({
            value: v,
            label: t(`costing.below_zero.${v}`),
          }))}
        />
      </div>
    </Dialog>
  )
}
