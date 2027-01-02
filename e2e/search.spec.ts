import { guestOrderingApi, publicPageApi, reservationsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

for (const lang of ['en', 'ar'] as const) {
  const words = lang === 'ar' ? { dineIn: 'الأكل في المطعم', dir: 'rtl' } : { dineIn: 'Dine in', dir: 'ltr' }

  test(`a search engine finds the venue's page and a person opens it (${lang})`, async ({
    page,
    browser,
    request,
  }) => {
    const company = await signUp(page)
    const { branchId } = company
    await stockVenue(company)
    const shop = await api(page.request, guestOrderingApi.getShop, { branchId })
    const { url: _url, paused: _paused, busy: _busy, ...settings } = shop
    await api(page.request, guestOrderingApi.saveShop, {
      body: { ...settings, enabled: true, pickup: true },
      branchId,
    })
    const rules = await api(page.request, reservationsApi.getRules, { branchId })
    await api(page.request, reservationsApi.saveRules, { body: { ...rules, online: true }, branchId })
    const slug = `found-${Date.now()}-${lang}`
    await api(page.request, publicPageApi.save, {
      params: { branchId },
      body: {
        slug,
        published: true,
        content: {
          headlineEn: 'Book or order',
          headlineAr: 'احجز أو اطلب',
          aboutEn: '',
          aboutAr: '',
          coverFileId: null,
          dineIn: true,
          delivery: true,
          pickup: true,
          whatsapp: '',
          call: true,
        },
      },
    })
    const address = `/v/${slug}${lang === 'ar' ? '?lang=ar' : ''}`

    // What a crawler reads before any script runs.
    const html = await (await request.get(address)).text()
    expect(html).toContain(`<html lang="${lang}" dir="${words.dir}">`)
    expect(html).toMatch(new RegExp(`<link rel="canonical" href="[^"]+${address.replace('?', '\\?')}"`))
    const json = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? ''
    const data = JSON.parse(json)
    expect(data['@type']).toBe('Restaurant')
    expect(data.inLanguage).toBe(lang)
    expect(data.hasMenu.hasMenuSection.length).toBeGreaterThan(0)
    expect(data.openingHoursSpecification.length).toBeGreaterThan(0)
    expect(data.acceptsReservations).toContain(`/book/${branchId}`)
    expect(await (await request.get('/sitemap.xml')).text()).toContain(`/v/${slug}?lang=ar</loc>`)

    // The address carries its language, whatever the browser itself prefers.
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      locale: lang === 'ar' ? 'en-AE' : 'ar-AE',
    })
    const guest = await context.newPage()
    const plain = lang === 'ar' ? address : `${address}?lang=en`
    await guest.goto(plain)
    await expect(guest.getByRole('link', { name: words.dineIn })).toBeVisible()
    await expect(guest.locator('html')).toHaveAttribute('dir', words.dir)
    await expectGoodPage(guest)
    await context.close()
  })
}
