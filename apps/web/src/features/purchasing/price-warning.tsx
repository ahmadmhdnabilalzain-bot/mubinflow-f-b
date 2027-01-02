import { stockApi } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { parseMoney } from '@/features/purchasing/lines'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** Under a bill line: says when it is dearer than the last three bills, and which dishes that hurts. */
export function PriceWarning({
  ingredientId,
  baseUnit,
  qty,
  net,
}: {
  ingredientId: string
  baseUnit: 'g' | 'ml' | 'pc'
  qty: number | null
  net: string
}) {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const netFils = parseMoney(net)
  const check = useApi(stockApi.priceCheck, {
    params: { id: ingredientId },
    query: { qty: qty ?? 0, netFils: netFils ?? 0 },
    enabled: can('stock.view_cost') && Boolean(ingredientId && qty && netFils),
    keepPrevious: true,
  })
  const found = check.data
  if (!ingredientId || !qty || !netFils || !found?.dearer) return null
  // Micro-AED for one gram or millilitre is shown per kilogram or litre.
  const usualFils = Math.round((found.usualUnitCostMicro ?? 0) / (baseUnit === 'pc' ? 10_000 : 10))
  return (
    <div role="status" className="grid gap-1 rounded-card border border-line p-3 text-sm text-warn">
      <p className="font-medium">
        {t(`bills.dearer.${baseUnit}`, {
          percent: Math.round((found.riseBp ?? 0) / 100),
          usual: format.money(usualFils),
        })}
      </p>
      {found.dishes.length > 0 && (
        <p>
          {t('bills.dearer_dishes', {
            dishes: found.dishes
              .slice(0, 6)
              .map((d) => `${name(d)} (${Math.round(d.costBp / 100)}%)`)
              .join(t('bills.list_comma')),
          })}
        </p>
      )}
    </div>
  )
}
