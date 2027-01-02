import type { BaseUnit } from '@mubinflow/core'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** An amount in milli base units the way a cook says it: "4.4 kg", "500 ml", "12 pc". */
export function useQuantity() {
  const t = useT('common')
  const format = useFormat()
  return (qty: number, unit: BaseUnit): string => {
    const big = unit !== 'pc' && Math.abs(qty) >= 1_000_000
    const key = big ? (unit === 'g' ? 'kg' : 'l') : unit
    return `${format.number(qty / (big ? 1_000_000 : 1_000))} ${t(`unit.${key}`)}`
  }
}
