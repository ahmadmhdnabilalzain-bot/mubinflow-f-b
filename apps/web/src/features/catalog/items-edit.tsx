import { catalogApi, DIETS, type ItemChanges, PREP_AREAS, type PrepArea } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  CheckboxField,
  ChipGroup,
  Dialog,
  MoneyField,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { PRICE_REFRESHES } from './price-refreshes.ts'
import { NOW, useOnceOnly, useSayReplaced, type When, WhenFields, whenBody } from './when-fields.tsx'

/** One change to several dishes, made now or on a day to come. */
export function ItemsEditDialog({ onClose }: { onClose: () => void }) {
  const t = useT('catalog')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const { can } = useSession()
  const items = useApi(catalogApi.listItems)
  const [search, setSearch] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const [price, setPrice] = useState<number | null>(null)
  const [prepArea, setPrepArea] = useState('')
  const [archive, setArchive] = useState(false)
  const [diets, setDiets] = useState<string[]>([])
  const [when, setWhen] = useState<When>(NOW)
  const sayReplaced = useSayReplaced()
  const { onceOnly, plannedArrived } = useOnceOnly()
  const edit = useAction(catalogApi.editItems, {
    refreshes: PRICE_REFRESHES,
    onDone: ({ changed, planned, replaced }) => {
      sayReplaced(replaced)
      if (planned) plannedArrived()
      toast('done', t(planned ? 'several.planned' : 'several.done', { count: changed }))
      onClose()
    },
  })
  const query = search.trim().toLowerCase()
  const shown = (items.data ?? []).filter(
    (i) => i.status === 'active' && `${i.name} ${i.nameAr ?? ''}`.toLowerCase().includes(query),
  )
  const changes: ItemChanges = {
    ...(price !== null ? { priceFils: price } : {}),
    ...(prepArea ? { prepArea: prepArea as PrepArea } : {}),
    ...(archive ? { status: 'archived' as const } : {}),
    ...(diets.length ? { addDiets: diets as ItemChanges['addDiets'] } : {}),
  }
  const ready = chosen.length > 0 && Object.keys(changes).length > 0
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('several.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            disabled={!ready}
            busy={edit.isPending}
            onClick={() => edit.mutate({ body: onceOnly({ itemIds: chosen, changes, ...whenBody(when) }) })}
          >
            {when.date
              ? t('several.plan', { count: chosen.length })
              : t('several.apply', { count: chosen.length })}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <TextField label={t('common:search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <CheckboxField
          label={t('several.all_shown')}
          checked={shown.length > 0 && shown.every((i) => chosen.includes(i.id))}
          onChange={(on) =>
            setChosen(
              on
                ? [...new Set([...chosen, ...shown.map((i) => i.id)])]
                : chosen.filter((id) => !shown.some((i) => i.id === id)),
            )
          }
        />
        <ul className="max-h-48 overflow-y-auto rounded-control border border-line px-3 py-1">
          {shown.map((i) => (
            <li key={i.id}>
              <CheckboxField
                label={localName(i)}
                checked={chosen.includes(i.id)}
                onChange={(on) => setChosen(on ? [...chosen, i.id] : chosen.filter((x) => x !== i.id))}
              />
            </li>
          ))}
        </ul>
        {can('catalog.manage_prices') && (
          <MoneyField label={t('several.price')} value={price} onChange={setPrice} />
        )}
        <SelectField
          label={t('field.prepArea')}
          options={[
            { value: '', label: t('several.keep') },
            ...PREP_AREAS.map((a) => ({ value: a, label: t(`prep.${a}`) })),
          ]}
          value={prepArea}
          onChange={(e) => setPrepArea(e.target.value)}
        />
        <ChipGroup
          label={t('several.add_diets')}
          options={DIETS.map((d) => ({ value: d, label: t(`diet.${d}`) }))}
          value={diets}
          onChange={setDiets}
        />
        <CheckboxField label={t('several.archive')} checked={archive} onChange={setArchive} />
        <WhenFields value={when} onChange={setWhen} />
        {edit.error && (
          <p role="alert" className="text-danger">
            {errorText(edit.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

/** Changes that wait for their day, and those that could not be made. */
export function PlannedChanges() {
  const t = useT('catalog')
  const localName = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const planned = useApi(catalogApi.plannedChanges, { live: ['catalog'] })
  const cancel = useAction(catalogApi.cancelPlanned, { refreshes: PRICE_REFRESHES })
  const open = (planned.data ?? []).filter((p) => p.status === 'waiting' || p.status === 'failed')
  if (open.length === 0) return null
  return (
    <Card title={t('several.waiting')}>
      <ul className="grid gap-2">
        {open.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <span className="font-medium">
                {format.date(p.onDate)}
                {p.atTime && <span dir="ltr"> {p.atTime}</span>}
              </span>
              {p.status === 'failed' && <span className="ms-2 text-danger">{t('several.failed')}</span>}
              <span className="block text-sm text-ink-soft">
                {p.items.map(localName).join(', ')} ·{' '}
                {[
                  p.changes.priceFils !== undefined && format.money(p.changes.priceFils),
                  p.changes.prices && Object.values(p.changes.prices).map(format.money).join(' / '),
                  p.changes.prepArea && t(`prep.${p.changes.prepArea}`),
                  p.changes.status === 'archived' && t('several.archive'),
                  ...(p.changes.addDiets ?? []).map((d) => t(`diet.${d}`)),
                ]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            </span>
            {p.status === 'waiting' && can('catalog.manage_menu') && (
              <Button variant="secondary" onClick={() => cancel.mutate({ params: { id: p.id } })}>
                {t('several.cancel')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}
