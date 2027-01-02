import type { Deposit } from '@mubinflow/contracts'
import { type ReactNode, useState } from 'react'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, ConfirmDialog, TextField } from '@/shared/ui'

/** Whose a deposit is, for which booking and when it was taken. */
export function DepositFacts({ deposit }: { deposit: Deposit }) {
  const t = useT('payments')
  const format = useFormat()
  return (
    <div>
      <p className="font-semibold">
        <bdi>{deposit.who ?? deposit.detail ?? t('pay.deposit_of_booking')}</bdi> ·{' '}
        <span className="num">{format.money(deposit.leftFils)}</span>
      </p>
      {deposit.who && deposit.forAt && (
        <p>{t('deposit.booking_of', { name: deposit.who, time: format.dateTime(deposit.forAt) })}</p>
      )}
      <p className="text-sm text-ink-soft">
        {format.dateTime(deposit.takenAt)} · {t(`method.${deposit.method}`)}
      </p>
    </div>
  )
}

const nameOf = (deposit: Deposit) => deposit.who ?? deposit.detail ?? ''

/**
 * The deposits a bill may use: its own party's are offered. Anybody else's is found by name, and asked about before
 * it is used, so that one tap never pays a bill with another guest's money.
 */
export function DepositChoice({
  deposits,
  render,
}: {
  deposits: readonly Deposit[]
  /** The button that takes from a deposit. */
  render: (deposit: Deposit) => ReactNode
}) {
  const t = useT('payments')
  const [looking, setLooking] = useState(false)
  const [name, setName] = useState('')
  const [asked, setAsked] = useState<Deposit | null>(null)
  const [agreed, setAgreed] = useState<string[]>([])
  const own = deposits.filter((d) => d.matches || agreed.includes(d.id))
  const wanted = name.trim().toLocaleLowerCase()
  const others = deposits.filter(
    (d) => !own.includes(d) && wanted.length >= 2 && nameOf(d).toLocaleLowerCase().includes(wanted),
  )
  return (
    <>
      {own.map((deposit) => (
        <div key={deposit.id} className="grid gap-1">
          <DepositFacts deposit={deposit} />
          {render(deposit)}
        </div>
      ))}
      {!looking && deposits.some((d) => !own.includes(d)) && (
        <Button size="lg" variant="quiet" onClick={() => setLooking(true)}>
          {t('deposit.others')}
        </Button>
      )}
      {looking && (
        <div className="grid gap-2">
          <TextField label={t('deposit.search')} value={name} onChange={(e) => setName(e.target.value)} />
          {others.map((deposit) => (
            <Button key={deposit.id} size="lg" variant="secondary" onClick={() => setAsked(deposit)}>
              <bdi>{nameOf(deposit)}</bdi>
            </Button>
          ))}
          {wanted.length >= 2 && others.length === 0 && <p role="status">{t('deposit.none_found')}</p>}
        </div>
      )}
      <ConfirmDialog
        open={asked !== null}
        onClose={() => setAsked(null)}
        title={t('deposit.use_other_title')}
        body={asked ? t('deposit.use_other', { name: nameOf(asked) }) : ''}
        action={t('deposit.use_it')}
        onConfirm={() => {
          if (asked) setAgreed([...agreed, asked.id])
          setAsked(null)
          setLooking(false)
          setName('')
        }}
      />
    </>
  )
}
