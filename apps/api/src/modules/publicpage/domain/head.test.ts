import { describe, expect, it } from 'vitest'
import { type HeadFacts, withHead } from './head.ts'

const template = '<html lang="en" dir="ltr"><head><title>MubinFlow</title></head></html>'
const facts: HeadFacts = {
  lang: 'en',
  title: 'Saffron House',
  description: 'Book or order',
  url: 'https://example.test/v/saffron',
  alternates: { en: 'https://example.test/v/saffron', ar: 'https://example.test/v/saffron?lang=ar' },
  imageUrl: 'https://example.test/api/files/1?w=1280',
  structuredData: '{"@type":"Restaurant","name":"Saffron $1"}',
}

describe('the head of a public page', () => {
  it('replaces the app’s title with the venue’s, its preview and its search data', () => {
    const html = withHead(template, facts)
    expect(html).toContain('<title>Saffron House</title>')
    expect(html).toContain('<meta property="og:image" content="https://example.test/api/files/1?w=1280" />')
    expect(html).toContain(
      '<link rel="alternate" hreflang="ar" href="https://example.test/v/saffron?lang=ar" />',
    )
    expect(html).toContain(
      '<script type="application/ld+json">{"@type":"Restaurant","name":"Saffron $1"}</script>',
    )
    expect(html).not.toContain('MubinFlow')
  })

  it('reads right to left in Arabic', () => {
    expect(withHead(template, { ...facts, lang: 'ar' })).toContain('<html lang="ar" dir="rtl">')
  })

  it('keeps a venue’s own words from becoming markup', () => {
    const html = withHead(template, {
      ...facts,
      title: '"><script>alert(1)</script>',
      description: 'Mezze & $1 tea',
      structuredData: null,
    })
    expect(html).not.toContain('<script>')
    expect(html).toContain('content="Mezze &amp; $1 tea"')
  })
})
