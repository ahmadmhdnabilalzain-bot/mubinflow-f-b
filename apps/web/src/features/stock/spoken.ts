/** The number in what was said, as a person counting says it. Null when there is none. */
export function spokenQty(said: string): string | null {
  const text = said
    .toLowerCase()
    // Arabic-Indic digits and the Arabic decimal mark.
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/٫/g, '.')
  const half = /\b(a half|and a half|half)\b|(^|\s)(و ?)?(نص|نصف)($|\s)/.test(text)
  const found = /\d+(?:[.,]\d+)?/.exec(text)?.[0]?.replace(',', '.')
  if (found === undefined) return half ? '0.5' : null
  return half && !found.includes('.') ? `${found}.5` : found
}
