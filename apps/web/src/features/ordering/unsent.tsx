import { orderingApi, type SellableItem, type Unsent } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { PencilLine } from 'lucide-react'
import { useCallback, useEffect } from 'react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import type { BasketLine } from './basket.ts'

const HOLDER_KEY = 'mf.holder'
/** This browser's own name among the devices that may hold a basket. */
function holder(): string {
  const saved = localStorage.getItem(HOLDER_KEY)
  if (saved) return saved
  const made = newId()
  localStorage.setItem(HOLDER_KEY, made)
  return made
}

/** What other devices hold for an order. */
export const heldElsewhere = (unsent: readonly Unsent[]) => unsent.filter((u) => u.holder !== holder())

/**
 * Keeps the server told how much this device holds for an order, so that other staff know. The items themselves stay
 * here. Comparing with what the server says also puts right a note that was lost on the way.
 */
export function useNoteUnsent(
  orderId: string,
  unsent: readonly Unsent[],
  basket: readonly BasketLine[],
  items: ReadonlyMap<string, SellableItem>,
) {
  const { mutate } = useAction(orderingApi.noteUnsent, { refreshes: [orderingApi.order, orderingApi.board] })
  const count = Math.min(
    999,
    basket.reduce(
      (sum, l) => sum + (items.get(l.menuItemId)?.soldBy === 'portion' ? Math.round(l.qty / 1_000) : 1),
      0,
    ),
  )
  const known = unsent.find((u) => u.holder === holder())?.items ?? 0
  const note = useCallback(
    (held: number) => mutate({ params: { id: orderId }, body: { holder: holder(), items: held } }),
    [mutate, orderId],
  )
  useEffect(() => {
    if (count !== known) note(count)
  }, [count, known, note])
  /** For the moment the basket is sent and the screen is left at once. */
  return useCallback(() => note(0), [note])
}

/** "Somebody typed items and has not sent them", so that nobody thinks the table ordered nothing more. */
export function UnsentNote({ unsent, className }: { unsent: readonly Unsent[]; className?: string }) {
  const t = useT('ordering')
  const format = useFormat()
  return heldElsewhere(unsent).map((u) => (
    <span key={u.holder} className={className}>
      <PencilLine className="size-4 shrink-0" aria-hidden />
      {t('unsent.by', { count: u.items, name: u.by, time: format.time(u.at) })}
    </span>
  ))
}
