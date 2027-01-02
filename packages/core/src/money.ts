/** Money is a whole number of fils (1 AED = 100 fils). Never use fractions of a fils outside this package. */
export type Fils = number

/** Rates are basis points: 500 = 5%. */
export type BasisPoints = number

export const FILS_PER_AED = 100

/** Divides and rounds half away from zero, exactly. */
export function roundDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new RangeError('Division by zero')
  const negative = numerator < 0n !== denominator < 0n
  const n = numerator < 0n ? -numerator : numerator
  const d = denominator < 0n ? -denominator : denominator
  const q = (n * 2n + d) / (d * 2n)
  return negative ? -q : q
}

export function assertFils(value: number, label = 'amount'): void {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${label} must be a whole number of fils`)
}

/** Applies a basis-point rate to an amount. */
export function applyRate(amount: Fils, rate: BasisPoints): Fils {
  assertFils(amount)
  return Number(roundDiv(BigInt(amount) * BigInt(rate), 10_000n))
}

/** Parses "12", "12.5" or "12.50" into fils without floating point. */
export function parseAed(text: string): Fils {
  const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim())
  if (!match) throw new RangeError(`Not an AED amount: ${text}`)
  const fils = Number(match[2]) * FILS_PER_AED + Number((match[3] ?? '').padEnd(2, '0'))
  return match[1] ? -fils : fils
}

/**
 * A number as people write it in a file, such as "1,250.50", "12,50" or "١٢٫٥", as plain digits with a dot. Null when
 * it cannot be read without guessing: a wrong guess would price a dish ten or a hundred times too high.
 */
export function plainDecimal(text: string): string | null {
  const value = text.trim().replace(/٫/g, '.').replace(/٬/g, ',')
  if (/^-?\d+(\.\d+)?$/.test(value)) return value
  if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(value)) return value.replaceAll(',', '')
  // A comma before one or two digits can only be a decimal comma.
  if (/^-?\d+,\d{1,2}$/.test(value)) return value.replace(',', '.')
  return null
}

/** Plain "1234.50" form for documents and files. Use Intl for screens. */
export function formatAed(amount: Fils): string {
  assertFils(amount)
  const abs = Math.abs(amount)
  const text = `${Math.floor(abs / FILS_PER_AED)}.${String(abs % FILS_PER_AED).padStart(2, '0')}`
  return amount < 0 ? `-${text}` : text
}

/**
 * Splits a total across weights so the parts add up to the total exactly.
 * Leftover fils go to the largest remainders, then to the earliest position.
 */
export function allocate(total: Fils, weights: readonly number[]): Fils[] {
  assertFils(total, 'total')
  if (weights.length === 0) {
    if (total !== 0) throw new RangeError('Cannot allocate an amount across nothing')
    return []
  }
  for (const w of weights) {
    if (!Number.isSafeInteger(w) || w < 0) throw new RangeError('Weights must be whole numbers, zero or more')
  }
  const sum = weights.reduce((s, w) => s + BigInt(w), 0n)
  const effective = sum === 0n ? weights.map(() => 1n) : weights.map(BigInt)
  const divisor = sum === 0n ? BigInt(weights.length) : sum
  const sign = total < 0 ? -1 : 1
  const abs = BigInt(Math.abs(total))
  const parts = effective.map((w, index) => {
    const product = abs * w
    return { index, base: product / divisor, remainder: product % divisor }
  })
  let left = Number(abs - parts.reduce((s, p) => s + p.base, 0n))
  const order = [...parts].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  )
  const result = parts.map((p) => Number(p.base))
  for (const part of order) {
    if (left === 0) break
    result[part.index] = (result[part.index] ?? 0) + 1
    left -= 1
  }
  return result.map((value) => (value === 0 ? 0 : value * sign))
}

/** Splits a bill between people; the first ones carry the odd fils. */
export function splitEqually(total: Fils, people: number): Fils[] {
  if (!Number.isInteger(people) || people < 1) throw new RangeError('At least one person is needed')
  return allocate(
    total,
    Array.from({ length: people }, () => 1),
  )
}

/** Rounds a cash amount to the nearest coin. 25 fils is the smallest coin in everyday use. */
export function roundToCoin(amount: Fils, coin = 25): { payable: Fils; rounding: Fils } {
  assertFils(amount)
  const payable = Number(roundDiv(BigInt(amount), BigInt(coin))) * coin
  return { payable, rounding: payable - amount }
}

/**
 * What foreign notes are worth at the till: hundredths of the unit at a rate in millionths of a dirham, rounded down
 * to the smallest coin so that change can always be given.
 */
export function foreignValueFils(minor: number, rateMicros: number, coinFils: number): Fils {
  const exact = Math.floor((minor * rateMicros) / 1_000_000)
  return exact - (exact % coinFils)
}
