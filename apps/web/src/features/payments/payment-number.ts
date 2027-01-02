import { newId } from '@mubinflow/core'
import { useEffect, useState } from 'react'

/**
 * The number a payment is sent under, so that sending it again takes the money once. It is kept on this device
 * from the moment it is sent until the server answers or the bill shows it, also over a reload.
 */
export const numberFor = (kept: string | null, shown: readonly string[]): string =>
  kept && !shown.includes(kept) ? kept : newId()

export function usePaymentNumber(slot: string, shown: readonly string[]) {
  const storage = `mf.pay.${slot}`
  const [id, setId] = useState(() => numberFor(localStorage.getItem(storage), shown))
  /** Call as it is sent. */
  const keep = () => localStorage.setItem(storage, id)
  /** Call once the server said it has it. */
  const done = () => {
    localStorage.removeItem(storage)
    setId(newId())
  }
  // The answer was lost and the money is on the bill all the same: the next one is another payment.
  const arrived = shown.includes(id)
  // biome-ignore lint/correctness/useExhaustiveDependencies: done() is this render's own
  useEffect(() => {
    if (arrived) done()
  }, [arrived])
  return { id, keep, done }
}
