/** The list of every published page, and what a crawler may read. */
import { pageAddress, type SearchLang } from './address.ts'

const escapeXml = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export function sitemap(origin: string, slugs: string[]): string {
  const alternate = (slug: string, lang: SearchLang) =>
    `<xhtml:link rel="alternate" hreflang="${lang}" href="${escapeXml(pageAddress(origin, slug, lang))}"/>`
  const entries = slugs.flatMap((slug) =>
    (['en', 'ar'] as const).map(
      (lang) =>
        `<url><loc>${escapeXml(pageAddress(origin, slug, lang))}</loc>${alternate(slug, 'en')}${alternate(slug, 'ar')}</url>`,
    ),
  )
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.join('\n')}
</urlset>
`
}

export const robots = (origin: string): string =>
  `User-agent: *\nDisallow: /api/\nAllow: /api/files/\nAllow: /api/public-page/\nSitemap: ${origin}/sitemap.xml\n`
