import { type PortionCheckChoices, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { ScaleButton } from '@/features/devices/scale-button.tsx'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, EmptyState, QueryView, SelectField, TextField, useErrorText } from '@/shared/ui'

/** A plate on the scale at the pass: which dish, what is weighed, who cooked, and the figure. */
export default function WeighPage() {
  const t = useT('stock')
  const choices = useApi(stockApi.portionChoices)
  return (
    <div className="flex h-full flex-col">
      <PosHeader title={t('weigh.title')} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-xl gap-4 p-4">
          <p className="text-ink-soft">{t('weigh.intro')}</p>
          <QueryView query={choices}>
            {(data) =>
              data.dishes.length === 0 ? (
                <EmptyState title={t('weigh.empty')} body={t('weigh.empty_body')} />
              ) : (
                <Weigh choices={data} />
              )
            }
          </QueryView>
        </div>
      </div>
    </div>
  )
}

function Weigh({ choices }: { choices: PortionCheckChoices }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('stock')
  const [dishId, setDish] = useState(choices.dishes[0]?.menuItemId ?? '')
  const [ingredientId, setIngredient] = useState('')
  const [cookId, setCook] = useState('')
  const [grams, setGrams] = useState('')
  const dish = choices.dishes.find((d) => d.menuItemId === dishId)
  const ingredient = dish?.ingredients.find((i) => i.ingredientId === ingredientId) ?? dish?.ingredients[0]
  const save = useAction(stockApi.recordPortionCheck, {
    refreshes: [stockApi.portionReport],
    onDone: () => setGrams(''),
  })
  const said = save.data
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ingredient || grams === '') return
        save.mutate({
          body: {
            id: newId(),
            menuItemId: dishId,
            ingredientId: ingredient.ingredientId,
            weighedQty: Math.round(Number(grams) * 1_000),
            cookId: cookId || null,
          },
        })
      }}
    >
      <SelectField
        label={t('weigh.dish')}
        value={dishId}
        onChange={(e) => {
          setDish(e.target.value)
          setIngredient('')
          save.reset()
        }}
        options={choices.dishes.map((d) => ({ value: d.menuItemId, label: name(d) }))}
      />
      <SelectField
        label={t('weigh.ingredient')}
        value={ingredient?.ingredientId ?? ''}
        hint={ingredient ? t('weigh.recipe', { qty: format.qty(ingredient.qty, 'g') }) : undefined}
        onChange={(e) => setIngredient(e.target.value)}
        options={(dish?.ingredients ?? []).map((i) => ({ value: i.ingredientId, label: name(i) }))}
      />
      <SelectField
        label={t('weigh.cook')}
        value={cookId}
        onChange={(e) => setCook(e.target.value)}
        options={[
          { value: '', label: t('weigh.nobody') },
          ...choices.cooks.map((c) => ({ value: c.id, label: c.name })),
        ]}
      />
      <div className="flex items-end gap-2">
        <TextField
          className="flex-1"
          label={t('weigh.grams')}
          inputMode="decimal"
          dir="ltr"
          value={grams}
          onChange={(e) => setGrams(e.target.value.replace(/[^\d.]/g, ''))}
        />
        <ScaleButton onWeight={(weighed) => setGrams(String(weighed))} />
      </div>
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      <Button type="submit" size="lg" busy={save.isPending} disabled={grams === ''}>
        {t('weigh.save')}
      </Button>
      {said && (
        <p role="status" className="text-lg font-medium">
          {said.overQty === 0
            ? t('weigh.exact')
            : t(said.overQty > 0 ? 'weigh.over' : 'weigh.under', {
                qty: format.qty(Math.abs(said.overQty), 'g'),
              })}
        </p>
      )}
    </form>
  )
}
