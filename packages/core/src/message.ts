/** Texts sent to guests carry {name} style places. The server fills them when sending, the screens when previewing. */
export function fillMessage(text: string, values: Record<string, string>): string {
  return text
    .replace(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The places a text uses, in the order they appear, each once. */
export const placesIn = (text: string): string[] => [
  ...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '')),
]

/**
 * How the same text is registered with Meta: {1}, {2} in order of appearance, and the values sent with it in that order.
 */
export function asNumberedTemplate(text: string): { body: string; places: string[] } {
  const places = placesIn(text)
  return {
    body: text.replace(/\{(\w+)\}/g, (_, key: string) => `{{${places.indexOf(key) + 1}}}`),
    places,
  }
}
