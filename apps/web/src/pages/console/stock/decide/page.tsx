import { type Decisions, stockApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, EmptyState, PageHeader, QueryView, SelectField, useErrorText } from '@/shared/ui'

const refreshes = [stockApi.decisions, stockApi.list]

export default function DecidePage() {
  const t = useT('stock')
  const open = useApi(stockApi.decisions, { live: ['stock'] })
  return (
    <>
      <PageHeader title={t('decide.title')} intro={t('decide.intro')} />
      <div className="grid gap-4">
        <QueryView query={open}>
          {(d) =>
            d.recipes.length + d.ingredients.length + d.doubles.length === 0 ? (
              <EmptyState title={t('decide.empty')} body={t('decide.empty_body')} />
            ) : (
              <>
                {d.recipes.map((r) => (
                  <RecipeChoice key={`${r.targetId}:${r.version}`} clash={r} />
                ))}
                {d.ingredients.map((i) => (
                  <IngredientChoice key={i.id} clash={i} />
                ))}
                {d.doubles.map((double) => (
                  <Double key={double.ingredients.map((i) => i.id).join()} double={double} />
                ))}
              </>
            )
          }
        </QueryView>
        <JoinAny />
      </div>
    </>
  )
}

function Problem({ error }: { error: Error | null }) {
  const errorText = useErrorText('stock')
  return error ? (
    <p role="alert" className="text-danger">
      {errorText(error)}
    </p>
  ) : null
}

function RecipeChoice({ clash }: { clash: Decisions['recipes'][number] }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const decide = useAction(stockApi.decideRecipe, { refreshes })
  const choose = (use: 'inUse' | 'other') =>
    decide.mutate({ body: { kind: clash.kind, targetId: clash.targetId, version: clash.version, use } })
  return (
    <Card title={t('decide.recipe', { name: name(clash) })}>
      <div className="grid gap-4 sm:grid-cols-2">
        {(['inUse', 'other'] as const).map((use) => (
          <div key={use} className="grid content-start gap-2 rounded-card border border-line p-3">
            <h3 className="font-semibold">{t(`decide.side.${use}`)}</h3>
            <p className="text-sm text-ink-soft">{format.dateTime(clash[use].savedAt)}</p>
            <ul className="grid gap-1">
              {clash[use].lines.map((l, i) => (
                // The same ingredient can be listed once to add and once to remove.
                // biome-ignore lint/suspicious/noArrayIndexKey: a saved recipe never changes order
                <li key={i} className="flex justify-between gap-3">
                  <span>
                    {name(l)} {l.mode === 'remove' && t('decide.removed')}
                  </span>
                  <bdi className="num">{l.mode === 'add' && format.qty(l.qty, l.baseUnit)}</bdi>
                </li>
              ))}
            </ul>
            {can('stock.recipes') && (
              <Button
                variant={use === 'inUse' ? 'secondary' : 'primary'}
                busy={decide.isPending}
                onClick={() => choose(use)}
              >
                {t(`decide.use.${use}`)}
              </Button>
            )}
          </div>
        ))}
      </div>
      <Problem error={decide.error} />
    </Card>
  )
}

function IngredientChoice({ clash }: { clash: Decisions['ingredients'][number] }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const decide = useAction(stockApi.decideIngredient, { refreshes })
  const describe = (side: Decisions['ingredients'][number]['inUse']) => [
    [t('ingredient.name'), name(side)],
    [t('ingredient.category'), t(`category.${side.category}`)],
    [t('ingredient.usable'), format.percent(side.usableBp)],
    [t('ingredient.allergens'), side.allergens.map((a) => t(`allergen.${a}`)).join(', ') || '–'],
    [t('ingredient.storage'), t(`storage.${side.storage}`)],
    [t('decide.in_use_flag'), t(`decide.status.${side.status}`)],
  ]
  return (
    <Card title={t('decide.ingredient', { name: name(clash.inUse) })}>
      <div className="grid gap-4 sm:grid-cols-2">
        {(['inUse', 'other'] as const).map((use) => (
          <div key={use} className="grid content-start gap-2 rounded-card border border-line p-3">
            <h3 className="font-semibold">{t(`decide.side.${use}`)}</h3>
            <dl className="grid grid-cols-2 gap-1">
              {describe(clash[use]).map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-ink-soft">{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <Button
              variant={use === 'inUse' ? 'secondary' : 'primary'}
              busy={decide.isPending}
              onClick={() => decide.mutate({ body: { id: clash.id, use } })}
            >
              {t(`decide.use.${use}`)}
            </Button>
          </div>
        ))}
      </div>
      <Problem error={decide.error} />
    </Card>
  )
}

function Double({ double }: { double: Decisions['doubles'][number] }) {
  const t = useT('stock')
  const name = useLocalName()
  const join = useAction(stockApi.joinIngredients, { refreshes })
  const [first, ...rest] = double.ingredients
  if (!first) return null
  return (
    <Card title={t('decide.double', { name: name(first) })}>
      <p className="mb-3">{t('decide.double_body')}</p>
      {rest.map((other) => (
        <Button
          key={other.id}
          busy={join.isPending}
          onClick={() => join.mutate({ body: { keepId: first.id, otherId: other.id } })}
        >
          {t('decide.join_into_single')}
        </Button>
      ))}
      <Problem error={join.error} />
    </Card>
  )
}

/** Two things that are one under different names, which nothing can find by itself. */
function JoinAny() {
  const t = useT('stock')
  const name = useLocalName()
  const list = useApi(stockApi.list)
  const [keepId, setKeep] = useState('')
  const [otherId, setOther] = useState('')
  const join = useAction(stockApi.joinIngredients, {
    refreshes,
    onDone: () => {
      setKeep('')
      setOther('')
    },
  })
  const active = (list.data ?? []).filter((i) => i.status === 'active')
  const keep = active.find((i) => i.id === keepId)
  const options = (without: string) =>
    active
      .filter((i) => i.id !== without && (!keep || without === '' || i.baseUnit === keep.baseUnit))
      .map((i) => ({ value: i.id, label: name(i) }))
  return (
    <Card title={t('decide.join_title')}>
      <div className="grid gap-3 sm:max-w-md">
        <p className="text-sm text-ink-soft">{t('decide.join_body')}</p>
        <SelectField
          label={t('decide.keep')}
          value={keepId}
          onChange={(e) => {
            setKeep(e.target.value)
            setOther('')
          }}
          placeholder={t('recipe.choose')}
          options={options('')}
        />
        <SelectField
          label={t('decide.other')}
          value={otherId}
          onChange={(e) => setOther(e.target.value)}
          placeholder={t('recipe.choose')}
          options={keep ? options(keep.id) : []}
        />
        <Button
          className="justify-self-start"
          disabled={!keepId || !otherId}
          busy={join.isPending}
          onClick={() => join.mutate({ body: { keepId, otherId } })}
        >
          {t('decide.join_into_single')}
        </Button>
        <Problem error={join.error} />
      </div>
    </Card>
  )
}
