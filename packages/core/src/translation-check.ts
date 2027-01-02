const ADDED = /https?:|www\.|<[a-z/!]|\{\{/i
const digits = (value: string) => value.match(/\d+/g) ?? []

/**
 * Whether a text can be a translation of what was sent: no link or markup it did not have, no number of its own,
 * and not many times longer.
 */
export function believable(source: string, translated: string): boolean {
  const had = new Set(digits(source))
  return (
    translated.length <= source.length * 4 + 40 &&
    (!ADDED.test(translated) || ADDED.test(source)) &&
    digits(translated).every((d) => had.has(d))
  )
}
