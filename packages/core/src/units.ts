/**
 * Quantities are whole thousandths of a base unit ("milli"): 1 g = 1000, 1 kg = 1_000_000, 1 piece = 1000.
 * Base units are gram, millilitre and piece.
 */
export type QtyMilli = number
export type BaseUnit = 'g' | 'ml' | 'pc'
export type Unit = BaseUnit | 'mg' | 'kg' | 'cl' | 'l' | 'dozen'

const UNITS: Record<Unit, { base: BaseUnit; milli: number }> = {
  mg: { base: 'g', milli: 1 },
  g: { base: 'g', milli: 1_000 },
  kg: { base: 'g', milli: 1_000_000 },
  ml: { base: 'ml', milli: 1_000 },
  cl: { base: 'ml', milli: 10_000 },
  l: { base: 'ml', milli: 1_000_000 },
  pc: { base: 'pc', milli: 1_000 },
  dozen: { base: 'pc', milli: 12_000 },
}

export const UNIT_CODES = Object.keys(UNITS) as Unit[]

export function baseUnitOf(unit: Unit): BaseUnit {
  return UNITS[unit].base
}

/** Parses a decimal such as "1.25" in the given unit into milli base units, without floating point. */
export function toMilli(amount: string | number, unit: Unit): QtyMilli {
  const text = typeof amount === 'number' ? amount.toFixed(6) : amount.trim()
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text)
  if (!match) throw new RangeError(`Not a quantity: ${amount}`)
  const fraction = match[3] ?? ''
  const scale = 10n ** BigInt(fraction.length)
  const scaled = BigInt(`${match[2]}${fraction}`) * BigInt(UNITS[unit].milli)
  const milli = Number((scaled * 2n + scale) / (scale * 2n))
  return match[1] ? -milli : milli
}

/** Number in the given unit, for display only. */
export function fromMilli(qty: QtyMilli, unit: Unit): number {
  return qty / UNITS[unit].milli
}

/** Picks a readable unit: 1500 g becomes 1.5 kg. Display only. */
export function readableQty(qty: QtyMilli, base: BaseUnit): { value: number; unit: Unit } {
  const large: Unit | null = base === 'g' ? 'kg' : base === 'ml' ? 'l' : null
  const unit = large && Math.abs(qty) >= UNITS[large].milli ? large : base
  return { value: fromMilli(qty, unit), unit }
}
