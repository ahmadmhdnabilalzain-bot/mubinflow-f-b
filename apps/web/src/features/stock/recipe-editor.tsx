import {
  type Ingredient,
  type RecipeDetail,
  type RecipeKind,
  type RecipeLine,
  stockApi,
} from '@mubinflow/contracts'
import { localDate, newId } from '@mubinflow/core'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  IconButton,
  QueryView,
  SelectField,
  TextArea,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { QtyField, useUnits } from './units.tsx'

interface Props {
  kind: RecipeKind
  id: string
}

/** The recipe of a dish, an option or a prepared item, with what each part costs. Saving makes a new version. */
export function RecipeEditor({ kind, id }: Props) {
  const recipe = useApi(stockApi.recipe, { params: { kind, id }, live: ['stock'] })
  const choices = useApi(stockApi.choices)
  return (
    <QueryView query={recipe}>
      {(detail) => (
        <QueryView query={choices}>
          {({ ingredients }) => (
            <Form
              key={`${kind}:${id}:${detail.version}:${detail.versions[0]?.version ?? 0}`}
              kind={kind}
              id={id}
              detail={detail}
              ingredients={ingredients}
            />
          )}
        </QueryView>
      )}
    </QueryView>
  )
}

type Row = {
  key: string
  ingredientId: string
  qty: number | null
  mode: 'add' | 'remove'
  takeaway: boolean
  channels: RecipeLine['channels']
}

function Form({
  kind,
  id,
  detail,
  ingredients,
}: Props & { detail: RecipeDetail; ingredients: Ingredient[] }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const units = useUnits()
  const toast = useToast()
  const errorText = useErrorText('stock')
  const { can } = useSession()
  const editable = can('stock.recipes')
  const byId = new Map(ingredients.map((i) => [i.id, i]))
  const [rows, setRows] = useState<Row[]>(
    detail.lines.map((l) => ({ key: newId(), ...l, takeaway: l.channels.length > 0 })),
  )
  const [outputQty, setOutputQty] = useState<number | null>(detail.outputQty)
  const [scale, setScale] = useState(String(detail.scaleBp / 100))
  const [method, setMethod] = useState(detail.method ?? '')
  const [tried, setTried] = useState(false)
  // Empty: from today.
  const [from, setFrom] = useState('')
  const save = useAction(stockApi.saveRecipe, {
    refreshes: [stockApi.recipe, stockApi.dishes, stockApi.list, stockApi.detail],
    onDone: () => toast('done', t('recipe.saved')),
  })
  const withdraw = useAction(stockApi.withdrawRecipe, {
    refreshes: [stockApi.recipe, stockApi.dishes],
  })
  const share = new Map(detail.shares.map((s) => [s.ingredientId, s]))
  const set = (key: string, change: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)))
  const complete = rows.every((r) => r.ingredientId && (r.mode === 'remove' || r.qty))
  const prep = kind === 'prep' ? byId.get(id) : undefined
  const unitsOf = (mode: Row['mode']) =>
    rows.flatMap((r) => (r.mode === mode ? (byId.get(r.ingredientId)?.baseUnit ?? []) : []))
  const swaps = kind === 'option' && unitsOf('remove').some((unit) => unitsOf('add').includes(unit))

  const submit = () => {
    setTried(true)
    if (!complete || !outputQty) return
    save.mutate({
      params: { kind, id },
      body: {
        outputQty,
        scaleBp: Math.round(Number(scale || '100') * 100),
        method: method.trim() || null,
        effectiveFrom: from || null,
        lines: rows.map((r) => ({
          ingredientId: r.ingredientId,
          qty: r.qty ?? 0,
          mode: r.mode,
          channels: r.takeaway
            ? r.channels.length
              ? r.channels
              : ['takeaway', 'own_delivery', 'aggregator']
            : [],
        })),
      },
    })
  }

  return (
    <div className="grid gap-4">
      {(save.error ?? withdraw.error) && (
        <p role="alert" className="text-danger">
          {errorText(save.error ?? withdraw.error)}
        </p>
      )}
      {prep && (
        <QtyField label={t('recipe.makes')} value={outputQty} units={units(prep)} onChange={setOutputQty} />
      )}
      {kind === 'option' && (
        <SelectField
          label={t('recipe.scale')}
          hint={t('recipe.scale_hint')}
          value={scale}
          disabled={!editable}
          onChange={(e) => setScale(e.target.value)}
          options={[...new Set(['50', '75', '100', '125', '150', '200', '300', scale])]
            .sort((a, b) => Number(a) - Number(b))
            .map((v) => ({ value: v, label: `${v}%` }))}
        />
      )}
      {rows.length === 0 && <p className="text-ink-soft">{t(`recipe.empty.${kind}`)}</p>}
      <ul className="grid gap-3">
        {rows.map((row) => {
          const ingredient = byId.get(row.ingredientId)
          const cost = share.get(row.ingredientId)
          return (
            <li key={row.key} className="grid gap-2 rounded-card border border-line p-3">
              <div className="flex items-end gap-2">
                <SelectField
                  className="flex-1"
                  label={t('recipe.ingredient')}
                  value={row.ingredientId}
                  disabled={!editable}
                  error={tried && !row.ingredientId ? t('common:validation.required') : undefined}
                  onChange={(e) => set(row.key, { ingredientId: e.target.value, qty: null })}
                  placeholder={t('recipe.choose')}
                  options={ingredients
                    .filter((i) => i.id !== id)
                    .map((i) => ({ value: i.id, label: name(i) }))}
                />
                {editable && (
                  <IconButton
                    label={t('common:delete')}
                    onClick={() => setRows(rows.filter((r) => r.key !== row.key))}
                  >
                    <Trash2 className="size-4.5" aria-hidden />
                  </IconButton>
                )}
              </div>
              {kind === 'option' && (
                <SelectField
                  label={t('recipe.mode')}
                  value={row.mode}
                  onChange={(e) => set(row.key, { mode: e.target.value as Row['mode'], qty: null })}
                  options={[
                    { value: 'add', label: t('recipe.adds') },
                    { value: 'remove', label: t('recipe.removes') },
                  ]}
                />
              )}
              {ingredient && row.mode === 'add' && (
                <QtyField
                  key={row.ingredientId}
                  label={t('recipe.qty')}
                  value={row.qty}
                  start={ingredient.baseUnit}
                  units={units(ingredient)}
                  onChange={(qty) => set(row.key, { qty })}
                />
              )}
              {tried && row.mode === 'add' && row.ingredientId && !row.qty && (
                <p className="text-sm text-danger">{t('recipe.qty_needed')}</p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-soft">
                {ingredient?.category === 'packaging' ? (
                  <Toggle
                    label={t('recipe.takeaway_only')}
                    checked={row.takeaway}
                    onChange={(takeaway) => set(row.key, { takeaway })}
                  />
                ) : (
                  <span>
                    {ingredient && cost && cost.grossQty !== cost.qty
                      ? t('recipe.gross', { qty: format.qty(cost.grossQty, ingredient.baseUnit) })
                      : ''}
                  </span>
                )}
                {cost && cost.costMicro !== null && (
                  <span className="num font-medium text-ink">
                    {format.money(Math.round(cost.costMicro / 10_000))}
                  </span>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      {swaps && <p className="text-sm text-ink-soft">{t('recipe.swap_hint')}</p>}
      {editable && (
        <Button
          variant="secondary"
          className="justify-self-start"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() =>
            setRows([
              ...rows,
              { key: newId(), ingredientId: '', qty: null, mode: 'add', takeaway: false, channels: [] },
            ])
          }
        >
          {t('recipe.add_line')}
        </Button>
      )}
      {editable && (
        <TextField
          type="date"
          label={t('recipe.from')}
          hint={t('recipe.from_hint')}
          min={localDate(new Date())}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
      )}
      <Versions
        detail={detail}
        name={(ingredientId) => {
          const found = byId.get(ingredientId)
          return found ? name(found) : ''
        }}
        units={(ingredientId) => byId.get(ingredientId)?.baseUnit ?? 'g'}
        cancel={
          editable
            ? (effectiveFrom) => withdraw.mutate({ params: { kind, id }, body: { effectiveFrom } })
            : undefined
        }
      />
      {detail.costFils !== null && detail.version > 0 && kind !== 'option' && (
        <p className="text-lg font-semibold">
          {t(kind === 'prep' ? 'recipe.batch_cost' : 'recipe.cost', {
            amount: format.money(detail.costFils),
          })}
        </p>
      )}
      {detail.incomplete && <p className="text-warn">{t('recipe.incomplete')}</p>}
      {detail.allergens.length > 0 && (
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-sm">{t('recipe.allergens')}</span>
          {detail.allergens.map((a) => (
            <Badge key={a} tone="danger">
              {t(`allergen.${a}`)}
            </Badge>
          ))}
        </p>
      )}
      {kind !== 'option' && (
        <TextArea
          label={t('recipe.method')}
          value={method}
          disabled={!editable}
          onChange={(e) => setMethod(e.target.value)}
        />
      )}
      {editable && (
        <Button busy={save.isPending} onClick={submit}>
          {t('recipe.save')}
        </Button>
      )}
    </div>
  )
}

/** Changes waiting for their day, and what the recipe was before. */
function Versions({
  detail,
  name,
  units,
  cancel,
}: {
  detail: RecipeDetail
  name: (ingredientId: string) => string
  units: (ingredientId: string) => 'g' | 'ml' | 'pc'
  cancel: ((effectiveFrom: string) => void) | undefined
}) {
  const t = useT('stock')
  const format = useFormat()
  const others = detail.versions.filter((v) => v.status !== 'current')
  if (others.length === 0) return null
  return (
    <details>
      <summary className="cursor-pointer font-medium">
        {t('recipe.versions', { count: others.length })}
      </summary>
      <ul className="mt-2 grid gap-2">
        {others.map((v) => (
          <li key={v.version} className="grid gap-1 rounded-card border border-line p-3 text-sm">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">
                {t(v.status === 'scheduled' ? 'recipe.starts' : 'recipe.was', {
                  date: format.date(v.effectiveFrom ?? v.savedAt),
                })}
              </span>
              {v.status === 'scheduled' && cancel && (
                <Button size="sm" variant="quiet" onClick={() => cancel(v.effectiveFrom ?? '')}>
                  {t('recipe.cancel_change')}
                </Button>
              )}
            </span>
            <span className="text-ink-soft">
              {v.lines
                .map((l) =>
                  l.mode === 'remove'
                    ? `− ${name(l.ingredientId)}`
                    : `${name(l.ingredientId)} ${format.qty(l.qty, units(l.ingredientId))}`,
                )
                .join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}
