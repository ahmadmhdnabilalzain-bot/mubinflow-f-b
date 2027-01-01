/**
 * A phone number in international form (+971501234567), which is how a guest is recognised.
 * Accepts what people type in the UAE: 050 123 4567, 00971..., 971..., Arabic digits, spaces and dashes.
 * Returns null when it cannot be a phone number.
 */
export function normalisePhone(raw: string): string | null {
  const western = raw.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) & 0xf))
  const trimmed = western.trim()
  if (!/^\+?[\d\s().\-\u200e\u200f]+$/.test(trimmed)) return null
  let digits = trimmed.replace(/\D/g, '')
  if (!trimmed.startsWith('+')) {
    if (digits.startsWith('00')) digits = digits.slice(2)
    // A local number: mobiles are 05x and landlines 02 to 09, followed by seven digits.
    else if (digits.startsWith('0')) digits = `971${digits.slice(1)}`
    else if (digits.length === 9 && digits.startsWith('5')) digits = `971${digits}`
  }
  // A leading zero after the country code is a common slip: +971 050...
  digits = digits.replace(/^9710/, '971')
  if (digits.startsWith('971') && (digits.length < 11 || digits.length > 12)) return null
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null
}
