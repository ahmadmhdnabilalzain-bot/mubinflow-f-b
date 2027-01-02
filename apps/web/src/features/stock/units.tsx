import type { Pack } from '@mubinflow/contracts'
import { type BaseUnit, type QtyMilli, toMilli } from '@mubinflow/core'
import { useEffect, useId, useState } from 'react'
import { useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'

/** Fils for a kilogram, a litre or a piece, from micro-AED for a gram, a millilitre or a piece. */
export const unitPrice = (micro: number, baseUnit: BaseUnit) =>
  Math.round(micro / (baseUnit === 'pc' ? 10_000 : 10))

export interface UnitChoice {
  key: string
  label: string
  /** How many milli base units one of it is. */
  qty: number
}

export interface HasUnits {
  baseUnit: BaseUnit
  packs?: Pack[]
  bottleQty?: number | null
}

/** The units a person may type a quantity of this ingredient in. */
export function useUnits() {
  const t = useT('common')
  const ts = useT('stock')
  return (item: HasUnits): UnitChoice[] => {
    const unit = (key: 'g' | 'kg' | 'ml' | 'l' | 'pc' | 'dozen', qty: number) => ({
      key,
      label: t(`unit.${key}`),
      qty,
    })
    const standard =
      item.baseUnit === 'g'
        ? [unit('kg', 1_000_000), unit('g', 1_000)]
        : item.baseUnit === 'ml'
          ? [unit('l', 1_000_000), unit('ml', 1_000)]
          : [unit('pc', 1_000), unit('dozen', 12_000)]
    return [
      ...standard,
      ...(item.bottleQty ? [{ key: 'bottle', label: ts('unit.bottle'), qty: item.bottleQty }] : []),
      ...(item.packs ?? []).map((p) => ({ key: p.id, label: p.name, qty: p.qty })),
    ]
  }
}

/** "1.25" of a unit in milli base units, without floating point mistakes. Null when not a number. */
export function parseQty(text: string, unitQty: number): QtyMilli | null {
  const clean = text.trim().replace(',', '.')
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(clean)) return null
  const thousandths = toMilli(clean.replace(/\.$/, '').replace(/^\./, '0.'), 'g')
  return Math.round((thousandths * unitQty) / 1_000)
}

const shown = (qty: QtyMilli, unitQty: number) => String(Math.round((qty / unitQty) * 1_000) / 1_000)

/** A number and its unit. The value is always in milli base units. */
export function QtyField({
  label,
  value,
  onChange,
  units,
  hideLabel,
  large,
  onDone,
  start,
  className,
}: {
  label: string
  value: QtyMilli | null
  onChange: (value: QtyMilli | null) => void
  units: UnitChoice[]
  hideLabel?: boolean
  /** For phones in a cold room. */
  large?: boolean
  /** The person left the field or pressed Enter. */
  onDone?: () => void
  /** The unit offered first. */
  start?: string
  className?: string
}) {
  const t = useT('stock')
  const id = useId()
  const [unitKey, setUnitKey] = useState(start ?? '')
  const unit = units.find((u) => u.key === unitKey) ?? units[0]
  const [text, setText] = useState(value === null || !unit ? '' : shown(value, unit.qty))
  // biome-ignore lint/correctness/useExhaustiveDependencies: only outside changes of the value rewrite the text
  useEffect(() => {
    if (!unit || parseQty(text, unit.qty) === value) return
    setText(value === null ? '' : shown(value, unit.qty))
  }, [value])
  const box = cx('rounded-control border border-line bg-surface text-ink', large ? 'h-14 text-lg' : 'h-11')
  return (
    <div className={cx('grid content-start gap-1.5', className)}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-sm font-medium'}>
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          inputMode="decimal"
          dir="ltr"
          className={cx(box, 'w-full min-w-0 px-3')}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            if (unit) onChange(parseQty(e.target.value, unit.qty))
          }}
          onBlur={() => onDone?.()}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <select
          aria-label={`${label}: ${t('unit.label')}`}
          className={cx(box, 'max-w-40 shrink-0 px-2')}
          value={unit?.key}
          onChange={(e) => {
            setUnitKey(e.target.value)
            // The number stays what was typed; its meaning changes with the unit.
            const next = units.find((u) => u.key === e.target.value)
            if (next) onChange(parseQty(text, next.qty))
          }}
        >
          {units.map((u) => (
            <option key={u.key} value={u.key}>
              {u.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
