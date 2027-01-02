import type { Allergen, GuestAllergiesTold } from '@mubinflow/contracts'
import { useCallback, useEffect, useState } from 'react'
import { api } from './api.ts'
import { useText } from './text.ts'
import { Button, Problem } from './ui.tsx'

type Status =
  { is: 'quiet' } | { is: 'failed' } | { is: 'told'; list: string; served: GuestAllergiesTold['served'] }

/**
 * Sends what the guest said to an order that is already running, and says the kitchen knows only once the server
 * has answered. Sent again after a reload: saying it twice tells the staff once.
 */
export function ToldAllergies({
  mine,
  orderNumber,
  online,
}: {
  mine: readonly Allergen[]
  /** The order on this phone, once there is one. */
  orderNumber: number | null
  online: boolean
}) {
  const x = useText()
  const [status, setStatus] = useState<Status>({ is: 'quiet' })
  const list = mine.join()

  const send = useCallback(async () => {
    try {
      const answer = await api.allergies({ allergies: list.split(',') as Allergen[], allergyConsent: true })
      setStatus(answer.told ? { is: 'told', list, served: answer.served } : { is: 'quiet' })
    } catch {
      setStatus({ is: 'failed' })
    }
  }, [list])

  // Also once an order appears that a waiter or another phone started.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new order is to be told afresh
  useEffect(() => {
    setStatus({ is: 'quiet' })
    if (list && online) send()
  }, [list, online, orderNumber, send])

  if (!list) return null
  // With no order yet it goes with the one they send, so there is nothing to warn about.
  const unsent = status.is === 'failed' || (!online && orderNumber !== null)
  if (unsent) {
    return (
      <div className="grid gap-2">
        <Problem>{x.t('mine.not_sent')}</Problem>
        <Button look="secondary" wide onClick={send}>
          {x.t('mine.send_again')}
        </Button>
      </div>
    )
  }
  if (status.is !== 'told' || status.list !== list) return null
  return (
    <div className="grid gap-2">
      <p role="status" className="rounded-control bg-brand-soft p-3 font-semibold">
        {x.t('mine.kitchen_knows')}
      </p>
      {status.served.length > 0 && (
        <Problem>{x.t('mine.served', { list: status.served.map(x.name).join(x.t('list_comma')) })}</Problem>
      )}
    </div>
  )
}
