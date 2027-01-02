import { catalogApi, devicesApi, type SellableItem } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { ScaleButton } from '@/features/devices/scale-button'
import { PosHeader } from '@/features/ordering/pos-header'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  EmptyState,
  LinkButton,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function LabelsPage() {
  const t = useT('devices')
  const { can } = useSession()
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'counter' }, live: ['catalog'] })
  return (
    <div className="flex h-full flex-col">
      <PosHeader title={t('labels.title')} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto max-w-md">
          <p className="mb-4 text-ink-soft">{t('labels.intro')}</p>
          <QueryView query={menu}>
            {(data) => {
              const weighed = data.items.filter((i) => i.soldBy === 'weight')
              return weighed.length === 0 ? (
                <EmptyState
                  title={t('labels.empty')}
                  body={t('labels.empty_body')}
                  action={
                    can('catalog.view_menu') && (
                      <LinkButton to="/menu/items">{t('labels.empty_action')}</LinkButton>
                    )
                  }
                />
              ) : (
                <LabelForm items={weighed} />
              )
            }}
          </QueryView>
        </div>
      </div>
    </div>
  )
}

function LabelForm({ items }: { items: SellableItem[] }) {
  const t = useT('devices')
  const localName = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('devices')
  const [itemId, setItemId] = useState(items[0]?.id ?? '')
  const [grams, setGrams] = useState('')
  const [useBy, setUseBy] = useState('')
  const [copies, setCopies] = useState('1')
  const item = items.find((i) => i.id === itemId) ?? items[0]
  const print = useAction(devicesApi.printLabel, {
    onDone: ({ jobIds }) =>
      jobIds.length ? toast('done', t('labels.sent')) : toast('error', t('labels.none')),
  })
  const weight = Math.round(Number(grams))
  // A weighed item's price is the price of one kilo.
  const price = item ? Math.round((item.priceFils * weight) / 1_000) : 0
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!item) return
    print.mutate(
      {
        body: {
          menuItemId: item.id,
          name: item.name,
          ...(item.nameAr ? { nameAr: item.nameAr } : {}),
          grams: weight,
          pricePerKgFils: item.priceFils,
          ...(useBy ? { useBy } : {}),
          copies: Number(copies) || 1,
        },
      },
      { onError: (e) => toast('error', errorText(e)) },
    )
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <SelectField
        label={t('labels.item')}
        value={itemId}
        onChange={(e) => setItemId(e.target.value)}
        options={items.map((i) => ({ value: i.id, label: localName(i) }))}
      />
      <TextField
        label={t('labels.grams')}
        inputMode="numeric"
        dir="ltr"
        value={grams}
        onChange={(e) => setGrams(e.target.value.replace(/\D/g, '').slice(0, 5))}
      />
      <ScaleButton onWeight={(read) => setGrams(String(read))} />
      <TextField
        label={t('labels.use_by')}
        type="date"
        value={useBy}
        onChange={(e) => setUseBy(e.target.value)}
      />
      <TextField
        label={t('labels.copies')}
        inputMode="numeric"
        dir="ltr"
        value={copies}
        onChange={(e) => setCopies(e.target.value.replace(/\D/g, '').slice(0, 2))}
      />
      <p className="text-2xl font-semibold num">{format.money(price)}</p>
      <Button type="submit" size="lg" busy={print.isPending} disabled={!(weight > 0)}>
        {t('labels.print')}
      </Button>
    </form>
  )
}
