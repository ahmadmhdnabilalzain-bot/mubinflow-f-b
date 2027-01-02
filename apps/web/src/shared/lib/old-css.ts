/**
 * Makes the guests' stylesheet readable on an old phone. A browser from before cascade layers (Chrome 90) skips
 * everything inside `@layer`, which is the whole page. The build writes the layers in their order already, so taking
 * the wrappers away keeps what wins over what. Used by the build, never by the page itself.
 */
export function forOldPhones(css: string): string {
  return withViewportFallback(unlayer(css))
}

/** Where the block that opens at `open` ends, not counting braces inside quotes. */
function closeOf(css: string, open: number): number {
  let depth = 0
  let quote = ''
  for (let i = open; i < css.length; i++) {
    const c = css[i]
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return i
  }
  return css.length
}

function unlayer(css: string): string {
  const found = /@layer\b[^{;]*([{;])/.exec(css)
  if (!found) return css
  const before = css.slice(0, found.index)
  const start = found.index + found[0].length
  // A list of names only says the order, which the file already has.
  if (found[1] === ';') return before + unlayer(css.slice(start))
  const end = closeOf(css, start - 1)
  return before + unlayer(css.slice(start, end)) + unlayer(css.slice(end + 1))
}

const withViewportFallback = (css: string): string =>
  css.replace(/([\w-]+):(\d+(?:\.\d+)?)dvh/g, '$1:$2vh;$1:$2dvh')
