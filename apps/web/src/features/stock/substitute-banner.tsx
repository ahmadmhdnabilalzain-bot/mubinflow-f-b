import { stockApi } from '@mubinflow/contracts'
import { TriangleAlert } from 'lucide-react'
import { useFoodWords } from '@/entities/order'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'

/** On the kitchen screen while a substitute is in use: what it is, and which dishes gain an allergen. */
export function SubstituteBanner() {
  const { can } = useSession()
  return can('stock.view') ? <Lines /> : null
}

function Lines() {
  const t = useT('stock')
  const name = useLocalName()
  const words = useFoodWords()
  const list = useApi(stockApi.substitutes, { live: ['stock'] })
  const active = (list.data ?? []).filter((s) => s.activeSince)
  if (active.length === 0) return null
  return (
    <div role="note" className="border-b border-line bg-sunken p-2">
      {active.map((s) => (
        <p key={s.id} className="flex gap-2 text-lg font-semibold text-warn">
          <TriangleAlert className="size-6 shrink-0" aria-hidden />
          {t('substitutes.board', {
            substitute: name(s.substitute),
            ingredient: name(s.ingredient),
            dishes: s.dishes
              .filter((d) => d.adds.length > 0)
              .map((d) => `${name(d)} (${words.allergens(d.adds)})`)
              .join(' · '),
          })}
        </p>
      ))}
    </div>
  )
}
