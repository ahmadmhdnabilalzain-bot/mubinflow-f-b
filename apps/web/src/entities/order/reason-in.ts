interface Named {
  name: string
  nameAr: string | null
}

/**
 * A usual reason is stored in the words of whoever picked it, so it is found by either of its names. Words of one's own
 * stay as they were typed. A report may give several reasons joined by commas.
 */
export function reasonIn(
  usual: readonly Named[],
  stored: string,
  localName: (named: Named) => string,
  separator: string,
): string {
  const find = (text: string) => usual.find((r) => r.name === text || r.nameAr === text)
  const whole = find(stored)
  if (whole) return localName(whole)
  const parts = stored.split(', ')
  if (!parts.some(find)) return stored
  return parts
    .map((part) => {
      const found = find(part)
      return found ? localName(found) : part
    })
    .join(separator)
}
