import { stockApi } from '@mubinflow/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import { ApiError, call, keyOf } from '@/shared/api'
import { currentBranchId } from '@/shared/api/client'
import { createOutbox, type Waiting } from '@/shared/lib/outbox.ts'

export interface CountEntry extends Waiting {
  branchId: string | null
  countId: string
  ingredientId: string
  placeId: string
  qty: number | null
  /** When it was counted, by this phone's clock. */
  at: number
}

const STORE = 'mf.count-waiting'
const RETRY_MS = 15_000
let refresh: () => Promise<unknown> = async () => undefined

const box = createOutbox<CountEntry>({
  load: () => {
    try {
      return JSON.parse(localStorage.getItem(STORE) ?? '[]') as CountEntry[]
    } catch {
      return []
    }
  },
  keep: (entries) => {
    if (entries.length) localStorage.setItem(STORE, JSON.stringify(entries))
    else localStorage.removeItem(STORE)
  },
  send: async (entry) => {
    await call(stockApi.countLine, {
      params: { id: entry.countId },
      body: {
        ingredientId: entry.ingredientId,
        placeId: entry.placeId,
        qty: entry.qty,
        ageSeconds: Math.min(604_800, Math.max(0, Math.round((Date.now() - entry.at) / 1_000))),
      },
    })
    await refresh()
  },
  // No connection, a busy or broken server, or nobody signed in: the entry is still good.
  later: (error) =>
    !(error instanceof ApiError) ||
    error.status === 0 ||
    error.status === 401 ||
    error.status === 429 ||
    error.status >= 500,
  holds: (entry) => entry.branchId !== currentBranchId(),
})

/** What of one count has not reached the server yet, and a way to add to it. */
export function useCountOutbox(countId: string) {
  const client = useQueryClient()
  const state = useSyncExternalStore(box.subscribe, box.get)
  useEffect(() => {
    refresh = () => client.invalidateQueries({ queryKey: keyOf(stockApi.countSheet).slice(0, 2) })
    const send = () => void box.flush()
    send()
    window.addEventListener('online', send)
    const timer = window.setInterval(send, RETRY_MS)
    return () => {
      window.removeEventListener('online', send)
      window.clearInterval(timer)
    }
  }, [client])
  const mine = (e: CountEntry) => e.countId === countId
  return {
    waiting: state.waiting.filter(mine),
    refused: state.refused.filter((r) => mine(r.entry)),
    add: (entry: Omit<CountEntry, 'key' | 'branchId' | 'countId' | 'at'>) =>
      box.add({
        ...entry,
        countId,
        branchId: currentBranchId(),
        at: Date.now(),
        key: `${countId}:${entry.ingredientId}:${entry.placeId}`,
      }),
    dismiss: box.dismiss,
  }
}
