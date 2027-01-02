import { guestsApi, type Order, orderingApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, TextField } from '@/shared/ui'
import { useOrderAction } from './order-action.ts'

/**
 * Finds a regular by name, phone or number and puts them on the order. Enter takes the first found, so a number
 * typed or scanned into the box needs no tap at all.
 */
export function FindGuest({ order, onDone }: { order: Order; onDone: () => void }) {
  const t = useT('ordering')
  const action = useOrderAction(onDone)
  const attach = useAction(orderingApi.attachGuest, action)
  const [q, setQ] = useState('')
  const found = useApi(guestsApi.lookup, { query: { q }, enabled: q.trim().length > 1, keepPrevious: true })
  const take = (guestId: string) =>
    attach.mutate({ params: { id: order.id }, body: { guestId } }, { onError: action.onError })
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        const first = found.data?.[0]
        if (first && !attach.isPending) take(first.id)
      }}
    >
      <TextField
        label={t('guest.find')}
        type="search"
        value={q}
        autoFocus
        onChange={(e) => setQ(e.target.value)}
      />
      {q.trim().length > 1 &&
        found.data?.map((g) => (
          <Button
            key={g.id}
            size="lg"
            variant="secondary"
            disabled={attach.isPending}
            onClick={() => take(g.id)}
          >
            <bdi>{g.name}</bdi>
            <bdi className="text-ink-soft num">{g.phoneEnd ? `…${g.phoneEnd}` : g.regularNumber}</bdi>
          </Button>
        ))}
    </form>
  )
}
