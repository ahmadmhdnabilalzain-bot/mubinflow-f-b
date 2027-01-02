import { type ReactNode, useState } from 'react'
import { useT } from '@/shared/i18n'
import { Button } from '@/shared/ui'

/** Remembered on this till, so that it is not asked for twice after a reload. */
const KEY = 'mf.handed'
const handed = (): string[] => JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]
export const markHanded = (id: string) =>
  localStorage.setItem(KEY, JSON.stringify([...handed(), id].slice(-50)))

/**
 * Money still to be put into the guest's hand. What and how much comes from the server's record of the payment or
 * refund, so it is told even when the till never heard the answer, until somebody says it was handed over.
 */
export function ToHand({ id, children }: { id: string; children: ReactNode }) {
  const t = useT('payments')
  const [done, setDone] = useState(() => handed().includes(id))
  if (done) return null
  return (
    <div
      data-testid="to-hand"
      className="grid justify-items-center gap-2 rounded-card border-2 border-brand bg-brand-soft p-4 text-center"
    >
      <p className="text-3xl font-bold">{children}</p>
      <Button
        size="lg"
        variant="secondary"
        onClick={() => {
          markHanded(id)
          setDone(true)
        }}
      >
        {t('hand.done')}
      </Button>
    </div>
  )
}
