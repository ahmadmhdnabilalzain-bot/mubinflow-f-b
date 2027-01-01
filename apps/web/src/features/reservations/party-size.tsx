import { useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { TextField } from '@/shared/ui'

const QUICK = [1, 2, 3, 4, 5, 6, 7, 8]

/** One tap for the usual sizes, a box for the rare big party. */
export function PartySize({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const t = useT('reservations')
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">{t('party')}</legend>
      <div className="flex flex-wrap items-center gap-2">
        {QUICK.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            onClick={() => onChange(n)}
            className={cx(
              'size-14 rounded-control border text-lg font-semibold',
              value === n ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface hover:bg-sunken',
            )}
          >
            {n}
          </button>
        ))}
        <TextField
          label={t('party_more')}
          hideLabel
          className="w-24"
          inputMode="numeric"
          dir="ltr"
          placeholder="9+"
          value={value > 8 ? String(value) : ''}
          onChange={(e) => onChange(Math.min(500, Number(e.target.value.replace(/\D/g, ''))))}
        />
      </div>
    </fieldset>
  )
}
