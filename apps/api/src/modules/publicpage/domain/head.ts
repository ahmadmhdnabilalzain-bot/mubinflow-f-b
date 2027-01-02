import type { SearchLang } from './address.ts'

/** What a link to a public page shows when it is shared, and what a search engine reads. */
export interface HeadFacts {
  lang: SearchLang
  title: string
  description: string
  url: string
  /** The same page in each language. */
  alternates: Record<SearchLang, string>
  imageUrl: string | null
  /** Ready ld+json text that is safe between script tags. */
  structuredData: string | null
}

const escaped = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)

/** The app's HTML with the page's own language, title, preview and search data. */
export function withHead(template: string, facts: HeadFacts): string {
  const meta = (key: 'name' | 'property', name: string, content: string) =>
    `<meta ${key}="${name}" content="${escaped(content)}" />`
  const alternate = (lang: string, href: string) =>
    `<link rel="alternate" hreflang="${lang}" href="${escaped(href)}" />`
  const tags = [
    `<title>${escaped(facts.title)}</title>`,
    meta('name', 'description', facts.description),
    `<link rel="canonical" href="${escaped(facts.url)}" />`,
    alternate('en', facts.alternates.en),
    alternate('ar', facts.alternates.ar),
    alternate('x-default', facts.alternates.en),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:title', facts.title),
    meta('property', 'og:description', facts.description),
    meta('property', 'og:url', facts.url),
    ...(facts.imageUrl ? [meta('property', 'og:image', facts.imageUrl)] : []),
    meta('name', 'twitter:card', facts.imageUrl ? 'summary_large_image' : 'summary'),
    ...(facts.structuredData ? [`<script type="application/ld+json">${facts.structuredData}</script>`] : []),
  ].join('\n    ')
  const dir = facts.lang === 'ar' ? 'rtl' : 'ltr'
  // Functions, so that a "$" in a venue's own words is kept as it is.
  return template
    .replace(/<html[^>]*>/, () => `<html lang="${facts.lang}" dir="${dir}">`)
    .replace(/<title>[^<]*<\/title>/, () => tags)
}
