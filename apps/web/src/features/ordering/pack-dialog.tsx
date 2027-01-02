import { orderingApi, type Packing } from '@mubinflow/contracts'
import { Minus, Plus, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useFoodWords, useQtyText } from '@/entities/order'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, CheckboxField, Dialog, QueryView, useErrorText, useToast } from '@/shared/ui'

/** Ticks a takeaway or delivery order into its bag, item by item, then prints a label for each bag. */
export function PackDialog({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const t = useT('ordering')
  const packing = useApi(orderingApi.packing, { params: { id: orderId }, live: ['ordering'] })
  return (
    <Dialog open onClose={onClose} title={t('pack.title', { number: packing.data?.orderNumber ?? '' })}>
      <QueryView query={packing}>{(data) => <Bag data={data} onClose={onClose} />}</QueryView>
    </Dialog>
  )
}

function Bag({ data, onClose }: { data: Packing; onClose: () => void }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const words = useFoodWords()
  const qtyText = useQtyText()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const [bags, setBags] = useState(data.bags)
  const refreshes = [orderingApi.packing, orderingApi.kitchen]
  const onError = (e: unknown) => toast('error', errorText(e))
  const tick = useAction(orderingApi.tickPacking, { refreshes })
  const done = useAction(orderingApi.finishPacking, { refreshes })
  const all = [...data.items, ...data.extras]
  const row = (key: string, checked: boolean, label: React.ReactNode) => (
    <li key={key} className="min-h-14 content-center text-lg">
      <CheckboxField
        label={label}
        checked={checked}
        onChange={(next) =>
          tick.mutate({ params: { id: data.orderId }, body: { key, checked: next } }, { onError })
        }
      />
    </li>
  )
  return (
    <div className="grid gap-4">
      <p className="text-ink-soft">
        {[t(`channel.${data.channel}`), data.customerName].filter(Boolean).join(' · ')}
      </p>
      {data.allergies.length > 0 && (
        <p
          role="alert"
          className="flex items-center gap-2 rounded-control bg-danger px-3 py-2 text-xl font-bold text-on-danger"
        >
          <TriangleAlert className="size-7 shrink-0" aria-hidden />
          {t('allergy.kitchen', { allergens: words.allergens(data.allergies) })}
        </p>
      )}
      <ul className="grid gap-1">
        {data.items.map((item) => {
          const detail = localName({ name: item.detail, nameAr: item.detailAr })
          return row(
            item.key,
            item.checked,
            <span>
              {qtyText(item)} {localName(item)}
              {detail && <span className="block text-base text-ink-soft">{detail}</span>}
            </span>,
          )
        })}
        {data.extras.map((extra) => row(extra.key, extra.checked, <span>{localName(extra)}</span>))}
      </ul>
      <div className="flex items-center gap-3">
        <span className="flex-1 font-semibold">{t('pack.bags')}</span>
        <Button
          size="lg"
          variant="secondary"
          aria-label={t('pack.fewer_bags')}
          disabled={bags <= 1}
          onClick={() => setBags(bags - 1)}
        >
          <Minus className="size-6" aria-hidden />
        </Button>
        <output className="w-8 text-center text-2xl font-semibold num">{bags}</output>
        <Button
          size="lg"
          variant="secondary"
          aria-label={t('pack.more_bags')}
          disabled={bags >= 12}
          onClick={() => setBags(bags + 1)}
        >
          <Plus className="size-6" aria-hidden />
        </Button>
      </div>
      {data.packed && (
        <p className="rounded-control bg-good-soft px-3 py-2 font-semibold" role="status">
          {t('pack.packed')}
        </p>
      )}
      <Button
        size="lg"
        busy={done.isPending}
        disabled={all.some((i) => !i.checked)}
        onClick={() => done.mutate({ params: { id: data.orderId }, body: { bags } }, { onError })}
      >
        {data.packed ? t('pack.print_again') : t('pack.done')}
      </Button>
      {data.packed && (
        <>
          <Link className="text-center underline" to={`/print/bag/${data.orderId}`}>
            {t('pack.print_here')}
          </Link>
          <Button size="lg" variant="secondary" onClick={onClose}>
            {t('common:close')}
          </Button>
        </>
      )}
    </div>
  )
}
