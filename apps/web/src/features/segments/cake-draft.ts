import type { CakeOrder } from '@mubinflow/contracts'
import { addDays, type Fils, newId } from '@mubinflow/core'
import { useState } from 'react'
import { todayDate } from './common.tsx'

export interface CakeLine {
  key: string
  menuItemId: string
  /** Pieces, or grams for things sold by weight. */
  amount: number | null
  /** What the menu asks: a size, a flavour. Null until touched: the menu's own defaults. */
  options: { optionId: string; qty: number }[] | null
}

export interface CakeDraft {
  /** Made with the draft and kept with it, so that a second try saves the same order and the same money. */
  id: string
  paymentId: string
  dueDay: string
  dueTime: string
  who: string
  phone: string
  lines: CakeLine[]
  note: string
  photo: string | null
  deposit: Fils | null
  method: 'cash' | 'card'
}

const stored = (order: string | null) => `mf.cake.${order ?? 'new'}`

export const readDraft = (order: string | null): CakeDraft | null =>
  JSON.parse(localStorage.getItem(stored(order)) ?? 'null') as CakeDraft | null

const blank = (start: CakeOrder | null): CakeDraft => ({
  id: start?.id ?? newId(),
  paymentId: newId(),
  dueDay: start?.dueDay ?? addDays(todayDate(), 1),
  dueTime: start?.dueTime ?? '',
  who: start?.name ?? '',
  phone: start?.phone ?? '',
  lines:
    start?.lines.map((l) => ({
      key: newId(),
      menuItemId: l.menuItemId,
      amount: l.qty / 1_000,
      options: l.options.length ? l.options.map((o) => ({ optionId: o.optionId, qty: o.qty })) : null,
    })) ?? [],
  note: start?.designNote ?? '',
  photo: start?.photoFileId ?? null,
  deposit: null,
  method: 'cash',
})

/**
 * What is typed on an order, kept on the device from the first letter until the server has it: a lost line, a
 * refusal, a closed panel or a reload takes nothing away.
 */
export function useCakeDraft(start: CakeOrder | null) {
  const order = start?.id ?? null
  const [resumed] = useState(() => readDraft(order) !== null)
  const [draft, setDraft] = useState(() => readDraft(order) ?? blank(start))
  const change = (patch: Partial<CakeDraft> | ((now: CakeDraft) => Partial<CakeDraft>)) =>
    setDraft((now) => {
      const next = { ...now, ...(typeof patch === 'function' ? patch(now) : patch) }
      localStorage.setItem(stored(order), JSON.stringify(next))
      return next
    })
  const forget = () => localStorage.removeItem(stored(order))
  return { draft, change, forget, resumed }
}
