import { type SurplusBoard, surplusApi } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  EmptyState,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function LeftoversPage() {
  const t = useT('surplus')
  const board = useApi(surplusApi.board, { live: ['ordering'] })
  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} />
      <QueryView query={board}>{(data) => <Board data={data} />}</QueryView>
    </>
  )
}

function Board({ data }: { data: SurplusBoard }) {
  const t = useT('surplus')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const localName = useLocalName()
  const refreshes = [surplusApi.board]
  const failed = (error: unknown) => toast('error', errorText(error))
  const settings = useAction(surplusApi.saveSettings, { refreshes })
  const close = useAction(surplusApi.close, { refreshes })
  return (
    <div className="grid max-w-2xl gap-5">
      <Toggle
        label={t('on')}
        hint={t('on_hint')}
        checked={data.on}
        onChange={(on) => settings.mutate({ body: { on } }, { onError: failed })}
      />
      {data.on && (
        <p className="text-sm text-ink-soft">
          {t('share')}{' '}
          <span dir="ltr" className="break-all" data-testid="leftovers-url">
            {data.url}
          </span>
        </p>
      )}
      <Add items={data.items} />
      <Card title={t('offers')}>
        {data.offers.length === 0 ? (
          <EmptyState title={t('none')} />
        ) : (
          <ul className="grid gap-3">
            {data.offers.map((o) => (
              <li key={o.id} data-offer={o.name} className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    <bdi>{localName(o)}</bdi> · {format.money(o.priceFils)}
                  </p>
                  <p className="text-sm text-ink-soft">
                    {t('sold', { taken: o.taken, portions: o.portions })} ·{' '}
                    {t('until', { time: format.time(o.collectUntil) })}
                  </p>
                </div>
                {o.closedAt ? (
                  <span className="text-sm text-ink-soft">{t('closed')}</span>
                ) : (
                  <Button
                    variant="secondary"
                    onClick={() => close.mutate({ params: { id: o.id } }, { onError: failed })}
                  >
                    {t('withdraw')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

/** What a date and time field reads as, on this device's clock. */
const local = (at: Date) =>
  new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

function Add({ items }: { items: SurplusBoard['items'] }) {
  const t = useT('surplus')
  const errorText = useErrorText('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const [item, setItem] = useState('')
  const [price, setPrice] = useState<Fils | null>(null)
  const [portions, setPortions] = useState('')
  const [until, setUntil] = useState(() => local(new Date(Date.now() + 60 * 60_000)))
  const [useBy, setUseBy] = useState('')
  const add = useAction(surplusApi.add, {
    refreshes: [surplusApi.board],
    onDone: () => {
      setItem('')
      setPrice(null)
      setPortions('')
    },
  })
  const ready = item && price !== null && Number(portions) > 0 && until && useBy
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (ready) {
      add.mutate({
        body: {
          menuItemId: item,
          priceFils: price,
          portions: Number(portions),
          collectUntil: new Date(until).toISOString(),
          useBy: new Date(useBy).toISOString(),
        },
      })
    }
  }
  return (
    <Card title={t('add')}>
      <form onSubmit={submit} className="grid gap-3">
        <SelectField
          label={t('dish')}
          value={item}
          onChange={(e) => setItem(e.target.value)}
          options={[
            { value: '', label: t('choose') },
            ...items.map((i) => ({ value: i.id, label: `${localName(i)} (${format.money(i.priceFils)})` })),
          ]}
        />
        <div className="grid grid-cols-2 gap-3">
          <MoneyField label={t('price')} value={price} onChange={setPrice} />
          <TextField
            label={t('portions')}
            inputMode="numeric"
            dir="ltr"
            value={portions}
            onChange={(e) => setPortions(e.target.value.replace(/\D/g, ''))}
          />
          <TextField
            label={t('collect_until')}
            type="datetime-local"
            value={until}
            onChange={(e) => setUntil(e.target.value)}
          />
          <TextField
            label={t('use_by')}
            hint={t('use_by_hint')}
            type="datetime-local"
            value={useBy}
            onChange={(e) => setUseBy(e.target.value)}
          />
        </div>
        {add.error && (
          <p role="alert" className="text-danger">
            {errorText(add.error)}
          </p>
        )}
        <Button type="submit" busy={add.isPending} disabled={!ready}>
          {t('offer')}
        </Button>
      </form>
    </Card>
  )
}
