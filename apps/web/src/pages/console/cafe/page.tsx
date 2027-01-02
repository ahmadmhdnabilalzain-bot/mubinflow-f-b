import { type Cup, cafeApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { CountField } from '@/features/segments/common.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  EmptyState,
  LinkButton,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function CafePage() {
  const t = useT('segments')
  const cups = useApi(cafeApi.cups, { live: ['segments'] })
  return (
    <>
      <PageHeader
        title={t('cafe.title')}
        intro={t('cafe.intro')}
        actions={
          <LinkButton to="/print/cups" variant="secondary">
            {t('cafe.labels')}
          </LinkButton>
        }
      />
      <div className="grid gap-6">
        <QueryView query={cups}>
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState title={t('cafe.none')} body={t('cafe.none_body')} />
            ) : (
              <Queue cups={rows} />
            )
          }
        </QueryView>
        <Grinder />
      </div>
    </>
  )
}

function Queue({ cups }: { cups: Cup[] }) {
  const t = useT('segments')
  const name = useLocalName()
  const made = useAction(cafeApi.made, { refreshes: [cafeApi.cups] })
  const orders = [...new Set(cups.map((c) => c.orderId))]
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {orders.map((orderId) => {
        const own = cups.filter((c) => c.orderId === orderId)
        const first = own[0] as Cup
        return (
          <li
            key={orderId}
            className="grid content-start gap-2 rounded-card border border-line bg-surface p-4"
          >
            <NameField orderId={orderId} number={first.orderNumber} current={first.name ?? ''} />
            <ul className="grid gap-2">
              {own.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2">
                  <span>
                    <span className="text-lg font-semibold">
                      {name({ name: c.drink, nameAr: c.drinkAr })}
                    </span>
                    {(c.options || c.note) && (
                      <span className="block text-ink-soft">
                        {[name({ name: c.options, nameAr: c.optionsAr }), c.note].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </span>
                  <Button size="lg" variant="secondary" onClick={() => made.mutate({ params: { id: c.id } })}>
                    {t('cafe.made')}
                  </Button>
                </li>
              ))}
            </ul>
          </li>
        )
      })}
    </ul>
  )
}

/** The name to call out, large. A tap turns it into a field, so sixty orders stay readable. */
function NameField({ orderId, number, current }: { orderId: string; number: number; current: string }) {
  const t = useT('segments')
  const [value, setValue] = useState<string | null>(null)
  const save = useAction(cafeApi.nameOrder, { refreshes: [cafeApi.cups], onDone: () => setValue(null) })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate({ params: { id: orderId }, body: { name: value ?? '' } })
  }
  if (value === null) {
    return (
      <button
        type="button"
        className="flex min-h-14 items-center justify-between gap-2 border-b border-line text-start"
        aria-label={t('cafe.name_on', { number })}
        onClick={() => setValue(current)}
      >
        <bdi className="truncate text-2xl font-bold">{current || `#${number}`}</bdi>
        <span className="text-sm text-ink-soft">{current ? `#${number}` : t('cafe.add_name')}</span>
      </button>
    )
  }
  return (
    <form onSubmit={submit} className="flex items-end gap-2">
      <TextField
        label={t('cafe.name_on', { number })}
        className="flex-1 [&_input]:h-14 [&_input]:text-xl"
        autoFocus
        value={value}
        maxLength={40}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button type="submit" size="lg" variant="secondary" busy={save.isPending}>
        {t('common:save')}
      </Button>
    </form>
  )
}

function Grinder() {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('segments')
  const data = useApi(cafeApi.coffees, { live: ['segments'] })
  const [id, setId] = useState(newId)
  const [ingredientId, setIngredient] = useState('')
  const [grams, setGrams] = useState<number | null>(null)
  const [shots, setShots] = useState<number | null>(2)
  const save = useAction(cafeApi.calibrate, {
    refreshes: [cafeApi.coffees],
    onDone: () => {
      setId(newId())
      setGrams(null)
      toast('done', t('common:saved'))
    },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      { params: { id }, body: { ingredientId, qty: (grams ?? 0) * 1_000, shots: shots ?? 1 } },
      { onError: (err) => toast('error', errorText(err)) },
    )
  }
  return (
    <Card title={t('cafe.grinder')} className="lg:max-w-2xl">
      <p className="mb-3 text-ink-soft">{t('cafe.grinder_hint')}</p>
      <form onSubmit={submit} className="grid items-end gap-3 sm:grid-cols-[1fr_8rem_8rem_auto]">
        <SelectField
          label={t('cafe.coffee')}
          value={ingredientId}
          placeholder={t('cafe.choose_coffee')}
          onChange={(e) => setIngredient(e.target.value)}
          options={(data.data?.ingredients ?? []).map((i) => ({ value: i.id, label: name(i) }))}
        />
        <CountField label={t('cafe.grams')} value={grams} onChange={setGrams} />
        <CountField label={t('cafe.shots')} value={shots} onChange={setShots} />
        <Button type="submit" busy={save.isPending} disabled={!ingredientId || !grams || !shots}>
          {t('cafe.record')}
        </Button>
      </form>
      <ul className="mt-3">
        {data.data?.today.map((c) => (
          <li key={c.id} className="text-ink-soft">
            {format.time(c.at)} · {c.ingredient} · {t('grams', { count: format.number(c.qty / 1_000) })} ·{' '}
            {c.by}
          </li>
        ))}
      </ul>
    </Card>
  )
}
