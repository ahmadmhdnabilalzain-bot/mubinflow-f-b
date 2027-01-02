import type { GuidePrices } from '@mubinflow/contracts'
import { GUIDE_CURRENCIES } from '@mubinflow/core'
import { useState } from 'react'
import { useT } from '@/shared/i18n'
import { TextField, Toggle } from '@/shared/ui'

const shown = (rateMicros: number | undefined) => (rateMicros ? String(rateMicros / 1_000_000) : '')

/** The rates behind the guide prices tourists can switch on. Dollars need none: the dirham is pegged to them. */
export function GuidePriceFields({
  value,
  onChange,
}: {
  value: GuidePrices
  onChange: (value: GuidePrices) => void
}) {
  const t = useT('ordering')
  // Kept as typed, so that "4." can become "4.01".
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(value.rates.map((r) => [r.code, shown(r.rateMicros)])),
  )
  const type = (code: string, text: string) => {
    const next = { ...typed, [code]: text.replace(',', '.').replace(/[^\d.]/g, '') }
    setTyped(next)
    onChange({
      ...value,
      rates: GUIDE_CURRENCIES.flatMap((c) => {
        const rateMicros = Math.round(Number(next[c] || 0) * 1_000_000)
        return c !== 'USD' && rateMicros >= 1_000 ? [{ code: c, rateMicros }] : []
      }),
    })
  }
  return (
    <div className="grid gap-3">
      <Toggle
        label={t('guests.guide_on')}
        hint={t('guests.guide_hint')}
        checked={value.on}
        onChange={(on) => onChange({ ...value, on })}
      />
      {value.on && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={t('guests.guide_source')}
              value={value.source ?? ''}
              maxLength={120}
              onChange={(e) => onChange({ ...value, source: e.target.value || null })}
            />
            <TextField
              label={t('guests.guide_date')}
              type="date"
              dir="ltr"
              value={value.asOf ?? ''}
              onChange={(e) => onChange({ ...value, asOf: e.target.value || null })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {GUIDE_CURRENCIES.filter((c) => c !== 'USD').map((code) => (
              <TextField
                key={code}
                label={t('guests.guide_rate', { code })}
                inputMode="decimal"
                dir="ltr"
                value={typed[code] ?? ''}
                onChange={(e) => type(code, e.target.value)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
