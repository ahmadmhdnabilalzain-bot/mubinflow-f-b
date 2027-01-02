/** EAN-13, and the in-store form of it that scale labels use: 2P IIIII WWWWW C. */

export function checkDigit(twelve: string): number {
  const sum = [...twelve].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10
}

/** 21, five digits of the item's number, five of the weight in grams, and the check digit. */
export function weightBarcode(plu: string, grams: number): string {
  if (!/^\d{1,5}$/.test(plu)) throw new RangeError('The item number has up to 5 digits')
  if (!Number.isInteger(grams) || grams < 0 || grams > 99_999) throw new RangeError('Weight out of range')
  const twelve = `21${plu.padStart(5, '0')}${String(grams).padStart(5, '0')}`
  return `${twelve}${checkDigit(twelve)}`
}

/** The item number and grams of a scale label, or null when the code is something else or was read wrong. */
export function readWeightBarcode(code: string): { plu: string; grams: number } | null {
  if (!/^2\d{12}$/.test(code) || checkDigit(code.slice(0, 12)) !== Number(code[12])) return null
  return { plu: String(Number(code.slice(2, 7))), grams: Number(code.slice(7, 12)) }
}

/**
 * A scale label that carries the price: prefix, five digits of the item's number, five of the price in fils, check
 * digit. Only for the prefixes the venue says its scale uses for this.
 */
export function readPriceBarcode(
  code: string,
  prefixes: readonly string[],
): { plu: string; priceFils: number } | null {
  if (!/^2\d{12}$/.test(code) || !prefixes.includes(code.slice(0, 2))) return null
  if (checkDigit(code.slice(0, 12)) !== Number(code[12])) return null
  return { plu: String(Number(code.slice(2, 7))), priceFils: Number(code.slice(7, 12)) }
}

const LEFT = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
]
const PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
]

/** The 95 narrow stripes of an EAN-13 code. "1" is black. */
export function ean13Bars(digits: string): string {
  if (!/^\d{13}$/.test(digits)) throw new RangeError('EAN-13 has 13 digits')
  const right = (d: string) => [...(LEFT[Number(d)] as string)].map((b) => (b === '1' ? '0' : '1')).join('')
  const even = (d: string) => [...right(d)].reverse().join('')
  const parity = PARITY[Number(digits[0])] as string
  const left = [...digits.slice(1, 7)].map((d, i) => (parity[i] === 'L' ? LEFT[Number(d)] : even(d)))
  return `101${left.join('')}01010${[...digits.slice(7)].map(right).join('')}101`
}
