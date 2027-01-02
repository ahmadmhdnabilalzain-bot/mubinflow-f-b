/** What a link to a public page shows when it is shared, and what a search engine lists. */
export interface HeadFacts {
  title: string
  description: string
  url: string
  imageUrl: string | null
}

const escaped = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)

/** The page's HTML with its own title and preview in place of the app's title. */
export function withHead(template: string, facts: HeadFacts): string {
  const meta = (key: 'name' | 'property', name: string, content: string) =>
    `<meta ${key}="${name}" content="${escaped(content)}" />`
  const tags = [
    `<title>${escaped(facts.title)}</title>`,
    meta('name', 'description', facts.description),
    `<link rel="canonical" href="${escaped(facts.url)}" />`,
    meta('property', 'og:type', 'website'),
    meta('property', 'og:title', facts.title),
    meta('property', 'og:description', facts.description),
    meta('property', 'og:url', facts.url),
    ...(facts.imageUrl ? [meta('property', 'og:image', facts.imageUrl)] : []),
    meta('name', 'twitter:card', facts.imageUrl ? 'summary_large_image' : 'summary'),
  ].join('\n    ')
  // A function, so that a "$" in a venue's own words is kept as it is.
  return template.replace(/<title>[^<]*<\/title>/, () => tags)
}
