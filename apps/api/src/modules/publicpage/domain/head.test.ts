import { describe, expect, it } from 'vitest'
import { withHead } from './head.ts'

const template = '<head><title>MubinFlow</title></head>'

describe('the head of a public page', () => {
  it('replaces the app’s title with the venue’s and its preview', () => {
    const html = withHead(template, {
      title: 'Saffron House',
      description: 'Book or order',
      url: 'https://example.test/v/saffron',
      imageUrl: 'https://example.test/api/files/1?w=1280',
    })
    expect(html).toContain('<title>Saffron House</title>')
    expect(html).toContain('<meta property="og:image" content="https://example.test/api/files/1?w=1280" />')
    expect(html).not.toContain('MubinFlow')
  })

  it('keeps a venue’s own words from becoming markup', () => {
    const html = withHead(template, {
      title: '"><script>alert(1)</script>',
      description: 'Mezze & $1 tea',
      url: 'https://example.test/v/x',
      imageUrl: null,
    })
    expect(html).not.toContain('<script>')
    expect(html).toContain('content="Mezze &amp; $1 tea"')
  })
})
