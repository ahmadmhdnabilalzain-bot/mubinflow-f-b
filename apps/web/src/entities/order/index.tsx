import type { Allergen, SellableItem } from '@mubinflow/contracts'
import { allGroups } from '@mubinflow/core'
import { useEffect, useState } from 'react'
import { useI18n, useLocalName, useOtherName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** Names of allergens and food tags in the person's language. */
export function useFoodWords() {
  const t = useT('ordering')
  const { lookup } = useI18n()
  return {
    allergens: (list: readonly Allergen[]) => list.map((a) => t(`allergen.${a}`)).join(t('list_comma')),
    /** "Leave out: onion". Unknown tags are shown as they are written on the menu. */
    tag: (tag: string) => lookup('ordering', `tag.${tag}`) ?? tag.replaceAll('_', ' '),
  }
}

/** "2×", or "350 g" for things sold by weight. Parts of a shared dish show as a fraction. */
export function useQtyText() {
  const format = useFormat()
  const t = useT('ordering')
  return (line: { qty: number; soldBy: string }) =>
    line.soldBy === 'weight'
      ? t('grams', { grams: format.number(line.qty / 1000) })
      : `${format.number(line.qty / 1000)}×`
}

/** The chosen options of a line, as one short sentence. */
export function useOptionsText() {
  const localName = useLocalName()
  const t = useT('ordering')
  return (
    options: readonly { name: string; nameAr: string | null; qty: number; onSide?: boolean | undefined }[],
  ) =>
    options
      .map((o) => {
        const words = o.qty > 1 ? `${o.qty}× ${localName(o)}` : localName(o)
        return o.onSide ? `${words} (${t('line.on_side')})` : words
      })
      .join(t('list_comma'))
}

/** The options in the other language. Empty when none of them has another word. */
export function useOtherOptionsText() {
  const otherName = useOtherName()
  const t = useT('ordering')
  return (options: readonly { name: string; nameAr: string | null; qty: number }[]) =>
    options.some((o) => otherName(o))
      ? options
          .map((o) => {
            const word = otherName(o) ?? o.name
            return o.qty > 1 ? `${o.qty}× ${word}` : word
          })
          .join(t('list_comma'))
      : ''
}

/** The time now, ticking, for timers on screens that stay open. */
export function useNow(everyMs = 10_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}

/** "19:00" for today, with the date for another day: when a pre-order is wanted. */
export function useDueText() {
  const format = useFormat()
  const t = useT('ordering')
  return (dueAt: string) => {
    const today = format.date(new Date().toISOString()) === format.date(dueAt)
    return t('due', { when: today ? format.time(dueAt) : format.dateTime(dueAt) })
  }
}

export const minutesSince = (iso: string, now: number) =>
  Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000))

export interface Choice {
  optionId: string
  qty: number
}

/** Allergens of an item with the chosen options, the same way the server works them out. */
export function allergensOf(item: SellableItem, chosen: readonly Choice[]): Allergen[] {
  const ids = new Set(chosen.map((c) => c.optionId))
  const picked = allGroups(item.groups)
    .flatMap((g) => g.options)
    .filter((o) => ids.has(o.id))
  const removed = new Set(picked.flatMap((o) => o.removesAllergens))
  return [
    ...new Set([...item.allergens.filter((a) => !removed.has(a)), ...picked.flatMap((o) => o.addsAllergens)]),
  ]
}
