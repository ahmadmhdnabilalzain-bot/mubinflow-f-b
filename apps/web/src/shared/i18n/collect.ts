/** Turns locale files into { namespace: { key: text } }. The folder name is the namespace. */
export function collect(files: Record<string, unknown>): Record<string, Record<string, string>> {
  return Object.fromEntries(
    Object.entries(files).map(([path, texts]) => [
      path.split('/').at(-2) ?? '',
      texts as Record<string, string>,
    ]),
  )
}
