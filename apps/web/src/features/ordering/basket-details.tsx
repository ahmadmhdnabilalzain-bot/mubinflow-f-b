import type { Allergen, SellableItem } from '@mubinflow/contracts'
import { allGroups } from '@mubinflow/core'
import { TriangleAlert } from 'lucide-react'
import { useFoodWords, useOptionsText } from '@/entities/order'
import { useLocalName, useT } from '@/shared/i18n'
import { type BasketLine, conflictsOf } from './basket.ts'

/** The seat, course, what to leave out and the note, in one quiet line. */
export function Details({
  line,
}: {
  line: { seat: number | null; course: number; note: string | null; leaveOut?: string[] }
}) {
  const t = useT('ordering')
  const words = useFoodWords()
  const parts = [
    line.seat ? t('seat.number', { seat: line.seat }) : null,
    line.course ? t(`course.${line.course}`) : null,
    line.leaveOut?.length
      ? t('line.leave_out', { what: line.leaveOut.map(words.tag).join(t('list_comma')) })
      : null,
    line.note,
  ].filter(Boolean)
  return parts.length ? <span className="block text-sm text-ink-soft">{parts.join(' · ')}</span> : null
}

export function Allergy({ found }: { found: readonly Allergen[] }) {
  const t = useT('ordering')
  const words = useFoodWords()
  if (found.length === 0) return null
  return (
    <span className="flex items-center gap-1 text-sm font-semibold text-danger">
      <TriangleAlert className="size-4 shrink-0" aria-hidden />
      {t('allergy.has', { allergens: words.allergens(found) })}
    </span>
  )
}

const optionsOf = (item: SellableItem | undefined, chosen: BasketLine['options'], standard: boolean) =>
  chosen.flatMap((c) => {
    const o = allGroups(item?.groups ?? [])
      .flatMap((g) => g.options)
      .find((x) => x.id === c.optionId)
    return o && (standard || !o.isDefault || c.onSide) ? [{ ...o, qty: c.qty, onSide: c.onSide }] : []
  })

/**
 * What is in an item that has not been sent. showStandard: also the usual size or milk, so that a counter can read
 * the whole drink back to the guest.
 */
export function BasketDetails({
  line,
  items,
  allergies,
  showStandard = false,
}: {
  line: BasketLine
  items: ReadonlyMap<string, SellableItem>
  allergies: readonly Allergen[]
  showStandard?: boolean
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const optionsText = useOptionsText()
  const options = optionsOf(items.get(line.menuItemId), line.options, showStandard)
  const dishes = (line.choices ?? []).flatMap((c) => {
    const dish = items.get(c.menuItemId)
    if (!dish) return []
    const own = optionsOf(dish, c.options, showStandard)
    return [own.length ? `${localName(dish)}: ${optionsText(own)}` : localName(dish)]
  })
  return (
    <>
      {options.length > 0 && <span className="block text-sm">{optionsText(options)}</span>}
      {dishes.length > 0 && <span className="block text-sm">{dishes.join(t('list_comma'))}</span>}
      <Details line={line} />
      <Allergy found={conflictsOf(line, items, allergies)} />
    </>
  )
}
