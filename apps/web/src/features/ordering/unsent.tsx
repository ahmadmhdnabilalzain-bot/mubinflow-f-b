import { type OrderLineRequest, orderingApi, type SellableItem, type Unsent } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { PencilLine } from 'lucide-react'
import { useCallback, useEffect, useRef } from 'react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { type BasketLine, toRequest } from './basket.ts'

const HOLDER_KEY = 'mf.holder'
/** This browser's own name among the devices that may hold a basket. */
export function holder(): string {
  const saved = localStorage.getItem(HOLDER_KEY)
  if (saved) return saved
  const made = newId()
  localStorage.setItem(HOLDER_KEY, made)
  return made
}

/** What other devices hold for an order. */
export const heldElsewhere = (unsent: readonly Unsent[]) => unsent.filter((u) => u.holder !== holder())

/**
 * Keeps the server told what this device holds and has not sent, for an order or, without one, for the counter
 * sale: other staff see how much, and a spare till can carry on if this device breaks. Comparing with what the
 * server says also puts right a note that was lost on the way.
 */
export function useNoteUnsent(
  orderId: string | null,
  unsent: readonly Unsent[],
  basket: readonly BasketLine[],
  items: ReadonlyMap<string, SellableItem>,
) {
  const order = useAction(orderingApi.noteUnsent, { refreshes: [orderingApi.order, orderingApi.board] })
  const counter = useAction(orderingApi.noteCounterUnsent)
  const count = Math.min(
    999,
    basket.reduce(
      (sum, l) => sum + (items.get(l.menuItemId)?.soldBy === 'portion' ? Math.round(l.qty / 1_000) : 1),
      0,
    ),
  )
  const known = orderId ? (unsent.find((u) => u.holder === holder())?.items ?? 0) : null
  const content = JSON.stringify(basket.map(toRequest))
  const inOrder = order.mutate
  const atCounter = counter.mutate
  const note = useCallback(
    (held: number, lines: string) => {
      const body = { holder: holder(), items: held, lines: JSON.parse(lines) as OrderLineRequest[] }
      if (orderId) inOrder({ params: { id: orderId }, body })
      else atCounter({ body })
    },
    [inOrder, atCounter, orderId],
  )
  // A change that keeps the count, such as another option, is sent as well: a spare till carries on from this.
  const sent = useRef<string | null>(null)
  useEffect(() => {
    // Nothing to say about a basket that was empty from the start and that the server knows nothing of.
    if (count === 0 && !known && sent.current === null) return
    const agreed = known === null || count === known
    if (agreed && (sent.current === content || (count === 0 && known !== null))) return
    sent.current = content
    note(count, content)
  }, [count, known, content, note])
  /** For the moment the basket is sent and the screen is left at once. */
  return useCallback(() => note(0, '[]'), [note])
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
