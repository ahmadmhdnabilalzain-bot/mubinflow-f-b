import type { Currency, TillSettings } from '@mubinflow/contracts'
import { foreignValueFils } from '@mubinflow/core'
import { useState } from 'react'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Dialog, SelectField, TextField } from '@/shared/ui'

/** A number with up to `places` decimals, handed on as a whole number of its smallest part. */
export function DecimalField({
  label,
  places,
  value,
  onChange,
  autoFocus,
}: {
  label: string
  places: number
  value: number | null
  onChange: (value: number | null) => void
  autoFocus?: boolean
}) {
  const unit = 10 ** places
  const [text, setText] = useState(value === null ? '' : String(value / unit))
  const shape = new RegExp(`^\\d*\\.?\\d{0,${places}}$`)
  return (
    <TextField
      label={label}
      inputMode="decimal"
      dir="ltr"
      autoFocus={autoFocus}
      value={text}
      onChange={(event) => {
        const next = event.target.value.replace(',', '.')
        if (!shape.test(next)) return
        setText(next)
        onChange(next === '' || next === '.' ? null : Math.round(Number(next) * unit))
      }}
    />
  )
}

/** Notes of another currency: what they are worth here and the change in dirhams, before they are taken. */
export function ForeignCashDialog({
  settings,
  dueFils,
  tipFils,
  busy,
  onClose,
  onTake,
}: {
  settings: TillSettings
  /** What is to be paid in cash, without the tip. */
  dueFils: number
  tipFils: number
  busy: boolean
  onClose: () => void
  onTake: (amountFils: number, foreign: { currency: Currency; minor: number }) => void
}) {
  const t = useT('payments')
  const format = useFormat()
  const [code, setCode] = useState(settings.currencies[0]?.code as Currency)
  const [minor, setMinor] = useState<number | null>(null)
  const rate = settings.currencies.find((c) => c.code === code)?.rateMicros ?? 0
  const worth = minor ? foreignValueFils(minor, rate, settings.coinFils) : 0
  // Too little for the whole bill pays a part of it.
  const amountFils = Math.min(dueFils, worth - tipFils)
  const change = worth - amountFils - tipFils
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('foreign.title')}
      footer={
        <Button
          size="lg"
          busy={busy}
          disabled={!minor || amountFils <= 0}
          onClick={() => minor && onTake(amountFils, { currency: code, minor })}
        >
          {t('foreign.take', { amount: format.money(Math.max(0, amountFils)) })}
        </Button>
      }
    >
      <div className="grid gap-3">
        <SelectField
          label={t('foreign.currency')}
          value={code}
          onChange={(e) => setCode(e.target.value as Currency)}
          options={settings.currencies.map((c) => ({ value: c.code, label: t(`currency.${c.code}`) }))}
        />
        <DecimalField label={t('foreign.received')} places={2} value={minor} onChange={setMinor} autoFocus />
        {worth > 0 && (
          <div role="status" className="grid gap-1">
            <p>{t('foreign.worth', { amount: format.money(worth) })}</p>
            <p className="text-3xl font-bold">
              {t('pay.change')}: <span className="num">{format.money(Math.max(0, change))}</span>
            </p>
          </div>
        )}
      </div>
    </Dialog>
  )
}
