import type { Deposit } from '@mubinflow/contracts'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button } from '@/shared/ui'

/**
 * Money already paid towards this bill, offered before any other: how much is held, what is then still to pay and
 * one button. It takes Enter, so that a cashier in a hurry does not take the whole bill a second time.
 */
export function HeldDeposit({
  deposit,
  openFils,
  partFils,
  tipFils,
  busy,
  onTake,
}: {
  deposit: Deposit
  openFils: number
  /** What this payment is for: all that is left, or one person's share. */
  partFils: number
  /** A deposit cannot pay a tip. */
  tipFils: number
  busy: boolean
  onTake: (amountFils: number) => void
}) {
  const t = useT('payments')
  const format = useFormat()
  const amountFils = Math.min(partFils, deposit.leftFils)
  return (
    <section
      aria-labelledby={`held-${deposit.id}`}
      className="flex flex-wrap items-center gap-3 rounded-card border-2 border-brand bg-brand-soft p-3"
    >
      <div className="me-auto">
        <h2 id={`held-${deposit.id}`} className="text-xl font-semibold">
          {t('pay.deposit_held')}: <span className="num">{format.money(deposit.leftFils)}</span>
        </h2>
        <p className="font-medium">
          {t('pay.deposit_then_left')}: <span className="num">{format.money(openFils - amountFils)}</span>
        </p>
        {tipFils > 0 && <p role="alert">{t('errors.no_tip_from_deposit')}</p>}
      </div>
      <Button
        size="lg"
        autoFocus
        busy={busy}
        disabled={tipFils > 0 || amountFils <= 0}
        onClick={() => onTake(amountFils)}
      >
        {t('pay.use_deposit', { amount: format.money(amountFils) })}
      </Button>
    </section>
  )
}
