import { type OrderLineRequest, orderingApi, paymentsApi, type TakePayment } from '@mubinflow/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import type { BasketLine } from '@/features/ordering/basket.ts'
import { ApiError, call, keyOf } from '@/shared/api'
import { currentBranchId } from '@/shared/api/client'
import { createOutbox, type Waiting } from '@/shared/lib/outbox.ts'

/** Cash that was put in the drawer, and what a guest was given back of it. */
export interface KeptCash extends Waiting {
  kind: 'cash'
  branchId: string | null
  checkId: string
  orderNumber: number
  body: TakePayment
  changeFils: number
}

/** What was typed for a table and sent to the kitchen. */
export interface KeptOrder extends Waiting {
  kind: 'order'
  branchId: string | null
  orderId: string
  /** The table or number, as a person would say it. */
  name: string
  /** As they were typed, to put back if the server will not take them. */
  typed: BasketLine[]
  body: { lines: OrderLineRequest[]; send: true; holdCourses: number[]; rush: boolean }
}

export type Kept = KeptCash | KeptOrder

const STORE = 'mf.till-waiting'
const RETRY_MS = 15_000
let refresh: () => Promise<unknown> = async () => undefined

const box = createOutbox<Kept>({
  load: () => {
    try {
      return JSON.parse(localStorage.getItem(STORE) ?? '[]') as Kept[]
    } catch {
      return []
    }
  },
  keep: (entries) => {
    if (entries.length) localStorage.setItem(STORE, JSON.stringify(entries))
    else localStorage.removeItem(STORE)
  },
  // Both carry their own key: sent again after a lost answer, the server takes them once.
  send: async (entry) => {
    if (entry.kind === 'cash') {
      await call(paymentsApi.pay, { params: { id: entry.checkId }, body: entry.body, requestKey: entry.key })
    } else {
      await call(orderingApi.addLines, {
        params: { id: entry.orderId },
        body: entry.body,
        requestKey: entry.key,
      })
    }
    await refresh()
  },
  // No connection, a busy or broken server, or nobody signed in: the entry is still good.
  later: (error) =>
    !(error instanceof ApiError) || [0, 401, 429].includes(error.status) || error.status >= 500,
  holds: (entry) => entry.branchId !== currentBranchId(),
})

/** Whether a failure was the line's rather than a refusal. */
export const noConnection = (error: unknown) => error instanceof ApiError && error.status === 0

export const keepCash = (entry: Omit<KeptCash, 'kind' | 'branchId'>) =>
  box.add({ ...entry, kind: 'cash', branchId: currentBranchId() })

export const keepOrder = (entry: Omit<KeptOrder, 'kind' | 'branchId'>) =>
  box.add({ ...entry, kind: 'order', branchId: currentBranchId() })

export const dismissKept = box.dismiss

/** What this device holds for the server, and what the server would not take. */
export function useKept() {
  return useSyncExternalStore(box.subscribe, box.get)
}

/** Sends what waits: now, when the connection is back and every so often. Mounted once, around the till screens. */
export function useSendKept() {
  const client = useQueryClient()
  useEffect(() => {
    refresh = () =>
      Promise.all(
        [paymentsApi.check, paymentsApi.till, orderingApi.order, orderingApi.board].map((e) =>
          client.invalidateQueries({ queryKey: keyOf(e).slice(0, 2) }),
        ),
      )
    const send = () => void box.flush()
    send()
    window.addEventListener('online', send)
    const timer = window.setInterval(send, RETRY_MS)
    return () => {
      window.removeEventListener('online', send)
      window.clearInterval(timer)
    }
  }, [client])
}
