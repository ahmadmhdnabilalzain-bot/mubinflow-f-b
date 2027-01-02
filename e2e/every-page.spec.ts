import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, signUp, test, useArabic } from './support/fixtures.ts'

const root = path.resolve(import.meta.dirname, '../apps/web/src')

/** Every page in the side menu and on the floor screens, read from the same files the menu is built from. */
const pages = globSync('pages/{console,pos}/**/route.ts', { cwd: root })
  .flatMap((file) => {
    const route = readFileSync(path.join(root, file), 'utf8')
    const address = /path: '([^']*)'/.exec(route)?.[1]
    return route.includes('nav:') && address !== undefined ? [`/${address}`] : []
  })
  .sort()

/**
 * A text key that found no words looks like "purchasing/bills.body" or "report.title", and a sentence whose value
 * was never filled in keeps its braces. Addresses of sites, mail and files also have dots, so they are let through.
 */
function rawKeys(text: string): string[] {
  const keys =
    text.match(/(?<![\w@./-])[a-z][a-z0-9_/-]+\.[a-z][a-z0-9_]+(?:\.[a-z0-9_]+)*(?![\w@/-])/g) ?? []
  const unfilled = text.match(/\{[a-zA-Z_]+\}/g) ?? []
  return [
    ...keys.filter((k) => !/\.(com|ae|ai|net|org|app|test|local|csv|xlsx|pdf|png|jpg|json)$/.test(k)),
    ...unfilled,
  ]
}

// The other journeys keep page help closed. Here it opens on each first visit, as for a new owner, and is read too.
test.use({ storageState: { cookies: [], origins: [] } })

for (const lang of ['en', 'ar'] as const) {
  test(`no page in the menu shows a raw text key (${lang})`, async ({ page }) => {
    test.setTimeout(420_000)
    await signUp(page, {
      venueTypes: ['restaurant', 'cafe', 'nightclub', 'hotel_outlet', 'beach_club', 'bakery', 'catering'],
      alcoholLicensed: true,
    })
    if (lang === 'ar') await useArabic(page)
    expect(pages.length).toBeGreaterThan(100)
    const found: string[] = []
    for (const address of pages) {
      await page.goto(address)
      // The page is there, and whatever it fetched has arrived.
      await expect
        .poll(() => page.evaluate(() => document.body.textContent?.trim().length ?? 0))
        .toBeGreaterThan(20)
      await expect(page.locator('[role="status"] .animate-spin')).toHaveCount(0)
      // What a person reads, and what is read out to them.
      const text = await page.evaluate(() =>
        [
          // biome-ignore lint/performance/useDomNodeTextContent: only what is shown on the screen matters.
          document.body.innerText,
          ...[...document.querySelectorAll('[aria-label], [placeholder], [title]')].flatMap((e) =>
            ['aria-label', 'placeholder', 'title'].map((a) => e.getAttribute(a) ?? ''),
          ),
        ].join('\n'),
      )
      found.push(...[...new Set(rawKeys(text))].map((key) => `${address}: ${key}`))
    }
    expect(found).toEqual([])
  })
}
