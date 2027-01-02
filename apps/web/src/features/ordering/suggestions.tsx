import type { SellableItem } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button } from '@/shared/ui'

/** "Something with that?": one tap adds it. */
export function Suggestions({
  dishes,
  onPick,
}: {
  dishes: readonly SellableItem[]
  onPick: (dish: SellableItem) => void
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  if (dishes.length === 0) return null
  return (
    <fieldset className="flex min-w-0 items-center gap-2 overflow-x-auto border-t border-line bg-brand-soft p-2">
      <legend className="sr-only">{t('suggest.title')}</legend>
      <span className="whitespace-nowrap px-1 text-sm font-semibold" aria-hidden>
        {t('suggest.title')}
      </span>
      {dishes.map((dish) => (
        <Button
          key={dish.id}
          size="lg"
          variant="secondary"
          className="shrink-0 whitespace-nowrap"
          icon={<Plus className="size-5" aria-hidden />}
          onClick={() => onPick(dish)}
        >
          {localName(dish)}
          {dish.soldBy === 'portion' && <span className="ms-2 num">{format.amount(dish.priceFils)}</span>}
        </Button>
      ))}
    </fieldset>
  )
}
