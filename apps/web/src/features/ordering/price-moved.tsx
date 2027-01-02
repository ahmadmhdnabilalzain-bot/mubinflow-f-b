import type { PriceAnswers } from '@mubinflow/contracts'
import { useState } from 'react'
import { ApiError } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Dialog } from '@/shared/ui'

interface Moved {
  lineId: string
  name: string
  nameAr: string | null
  wasFils: number
  nowFils: number
}
type Send = (answers: PriceAnswers) => void

/**
 * The server would not send a saved line: its price has moved since. The waiter is told, and says to send it at
 * the new one, or keeps the old one, which asks for the right to change prices.
 */
export function usePriceQuestion() {
  const [open, setOpen] = useState<{ lines: Moved[]; send: Send } | null>(null)
  return {
    open,
    close: () => setOpen(null),
    /** Takes the refusal up when it is this one. */
    ask(error: unknown, send: Send): boolean {
      if (!(error instanceof ApiError) || error.code !== 'price_moved') return false
      setOpen({ lines: (error.details as { lines: Moved[] }).lines, send })
      return true
    },
  }
}

export function PriceQuestion({ question }: { question: ReturnType<typeof usePriceQuestion> }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const { open, close } = question
  if (!open) return null
  const answer = (answers: PriceAnswers) => {
    close()
    open.send(answers)
  }
  return (
    <Dialog open onClose={close} title={t('price.moved_title')} size="sm">
      <div className="grid gap-4">
        <ul className="grid gap-1 text-lg">
          {open.lines.map((l) => (
            <li key={l.lineId}>
              {t('price.was_now', {
                name: localName(l),
                was: format.money(l.wasFils),
                now: format.money(l.nowFils),
              })}
            </li>
          ))}
        </ul>
        <Button
          size="lg"
          onClick={() => answer({ prices: open.lines.map(({ lineId, nowFils }) => ({ lineId, nowFils })) })}
        >
          {t('price.send_new')}
        </Button>
        <Button size="lg" variant="secondary" onClick={() => answer({ keepPrices: true })}>
          {t('price.keep_old')}
        </Button>
      </div>
    </Dialog>
  )
}
