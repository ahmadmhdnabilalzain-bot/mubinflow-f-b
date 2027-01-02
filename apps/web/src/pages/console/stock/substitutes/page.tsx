import { type Substitute, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useFoodWords } from '@/entities/order'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  Dialog,
  EmptyState,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
} from '@/shared/ui'
import { SomethingMissing } from './missing'

const refreshes = [stockApi.substitutes, stockApi.list]

export default function SubstitutesPage() {
  const t = useT('stock')
  const { can } = useSession()
  const list = useApi(stockApi.substitutes, { live: ['stock'] })
  const [adding, setAdding] = useState(false)
  return (
    <>
      <PageHeader
        title={t('substitutes.title')}
        intro={t('substitutes.intro')}
        actions={
          <>
            <PrintButton />
            {can('stock.recipes') && (
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
                {t('substitutes.add')}
              </Button>
            )}
          </>
        }
      />
      <div className="mb-4 max-w-2xl">
        <SomethingMissing />
      </div>
      <QueryView query={list}>
        {(rules) =>
          rules.length === 0 ? (
            <EmptyState title={t('substitutes.empty')} body={t('substitutes.empty_body')} />
          ) : (
            <div className="grid max-w-2xl gap-4">
              {rules.map((r) => (
                <Rule key={r.id} rule={r} />
              ))}
            </div>
          )
        }
      </QueryView>
      {adding && <Add onClose={() => setAdding(false)} />}
    </>
  )
}

function Rule({ rule }: { rule: Substitute }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const words = useFoodWords()
  const errorText = useErrorText('stock')
  const { can } = useSession()
  const [asking, setAsking] = useState(false)
  const start = useAction(stockApi.startSubstitute, { refreshes, onDone: () => setAsking(false) })
  const stop = useAction(stockApi.stopSubstitute, { refreshes })
  const remove = useAction(stockApi.saveSubstitute, { refreshes })
  const sides = { substitute: name(rule.substitute), ingredient: name(rule.ingredient) }
  const gaining = rule.dishes.filter((d) => d.adds.length > 0)
  const warnings = (
    <ul className="grid gap-1 text-sm">
      {gaining.length === 0 && <li className="text-ink-soft">{t('substitutes.no_new')}</li>}
      {gaining.map((d) => (
        <li key={d.menuItemId} className="font-semibold text-warn">
          {t('substitutes.adds', { dish: name(d), allergens: words.allergens(d.adds) })}
        </li>
      ))}
    </ul>
  )
  const error = start.error ?? stop.error ?? remove.error
  return (
    <Card
      title={`${sides.ingredient} → ${sides.substitute}`}
      actions={
        rule.activeSince && (
          <Badge tone="warn">{t('substitutes.in_use', { date: format.date(rule.activeSince) })}</Badge>
        )
      }
    >
      <p className="text-sm text-ink-soft">
        <bdi>{format.number(rule.ratioBp / 100)}%</bdi>
        {rule.dishes.length > 0 &&
          ` · ${t('substitutes.affects', { dishes: rule.dishes.map((d) => name(d)).join(' · ') })}`}
      </p>
      <div className="my-2">{warnings}</div>
      {error && (
        <p role="alert" className="text-danger">
          {errorText(error)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {can('stock.waste') &&
          (rule.activeSince ? (
            <Button size="lg" busy={stop.isPending} onClick={() => stop.mutate({ params: { id: rule.id } })}>
              {t('substitutes.stop')}
            </Button>
          ) : (
            <Button size="lg" onClick={() => setAsking(true)}>
              {t('substitutes.start')}
            </Button>
          ))}
        {can('stock.recipes') && !rule.activeSince && (
          <Button
            variant="quiet"
            onClick={() =>
              remove.mutate({
                params: { id: rule.id },
                body: {
                  ingredientId: rule.ingredient.id,
                  substituteId: rule.substitute.id,
                  ratioBp: rule.ratioBp,
                  targets: rule.targets,
                  note: rule.note,
                  archived: true,
                },
              })
            }
          >
            {t('substitutes.remove')}
          </Button>
        )}
      </div>
      {asking && (
        <Dialog
          open
          onClose={() => setAsking(false)}
          title={t('substitutes.confirm', sides)}
          footer={
            <Button
              size="lg"
              busy={start.isPending}
              onClick={() => start.mutate({ params: { id: rule.id } })}
            >
              {t('substitutes.start')}
            </Button>
          }
        >
          {warnings}
        </Dialog>
      )}
    </Card>
  )
}

function Add({ onClose }: { onClose: () => void }) {
  const t = useT('stock')
  const name = useLocalName()
  const errorText = useErrorText('stock')
  const choices = useApi(stockApi.choices)
  const dishes = useApi(stockApi.dishes)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [ratio, setRatio] = useState('100')
  const [targets, setTargets] = useState<string[]>([])
  const save = useAction(stockApi.saveSubstitute, { refreshes, onDone: onClose })
  const ingredients = choices.data?.ingredients ?? []
  const unit = ingredients.find((i) => i.id === from)?.baseUnit
  const ratioBp = Math.round(Number(ratio.replace(',', '.')) * 100)
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('substitutes.add')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!from || !to || !(ratioBp > 0)}
          onClick={() =>
            save.mutate({
              params: { id: newId() },
              body: { ingredientId: from, substituteId: to, ratioBp, targets, note: null, archived: false },
            })
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <SelectField
          label={t('substitutes.instead_of')}
          placeholder={t('recipe.choose')}
          value={from}
          onChange={(e) => {
            setFrom(e.target.value)
            setTo('')
          }}
          options={ingredients.map((i) => ({ value: i.id, label: name(i) }))}
        />
        <SelectField
          label={t('substitutes.use')}
          placeholder={t('recipe.choose')}
          value={to}
          onChange={(e) => setTo(e.target.value)}
          options={ingredients
            .filter((i) => i.id !== from && i.baseUnit === unit)
            .map((i) => ({ value: i.id, label: name(i) }))}
        />
        <TextField
          label={t('substitutes.ratio')}
          inputMode="decimal"
          dir="ltr"
          value={ratio}
          onChange={(e) => setRatio(e.target.value)}
        />
        <fieldset className="grid max-h-48 gap-1 overflow-y-auto">
          <legend className="text-sm font-medium">{t('substitutes.where')}</legend>
          {(dishes.data ?? [])
            .filter((d) => d.hasRecipe)
            .map((d) => (
              <CheckboxField
                key={d.menuItemId}
                label={name(d)}
                checked={targets.includes(d.menuItemId)}
                onChange={(on) =>
                  setTargets(on ? [...targets, d.menuItemId] : targets.filter((x) => x !== d.menuItemId))
                }
              />
            ))}
        </fieldset>
      </div>
    </Dialog>
  )
}
