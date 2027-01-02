import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** "2" for pieces, "250 g" or "1.5 kg" for things sold by weight (kept as grams x 1000). */
export function useQuantity() {
  const t = useT('segments')
  const format = useFormat()
  return (line: { qty: number; byWeight: boolean }) => {
    if (!line.byWeight) return format.number(line.qty / 1_000)
    const grams = line.qty / 1_000
    return grams >= 1_000
      ? t('kg', { count: format.number(grams / 1_000) })
      : t('grams', { count: format.number(grams) })
  }
}
