import type { DepositChoiceKind } from '@mubinflow/contracts'
import { useT } from '@/shared/i18n'

const CHOICES: readonly DepositChoiceKind[] = ['keep', 'give_back']

/** What happens to deposit money a bill does not use: kept for later, or given back. Said, never assumed. */
export function DepositFate({
  legend,
  value,
  onChange,
}: {
  legend: string
  value: DepositChoiceKind | null
  onChange: (choice: DepositChoiceKind) => void
}) {
  const t = useT('payments')
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 font-semibold">{legend}</legend>
      {CHOICES.map((choice) => (
        <label
          key={choice}
          className="flex min-h-14 items-center gap-3 rounded-control border border-line bg-surface px-3 text-lg"
        >
          <input
            type="radio"
            className="size-5"
            name="deposit-fate"
            checked={value === choice}
            onChange={() => onChange(choice)}
          />
          {t(choice === 'keep' ? 'deposit.keep' : 'deposit.give_now')}
        </label>
      ))}
    </fieldset>
  )
}
