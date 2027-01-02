import { guestOrderingApi, identityApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

test('a brand of a shared kitchen has its own shop page and code', async ({ page, browser }) => {
  const company = await signUp(page)
  await stockVenue(company)
  const brand = crypto.randomUUID()
  await api(page.request, identityApi.saveBrand, {
    params: { id: brand },
    body: { name: 'Burger Yard' },
  })
  await api(page.request, guestOrderingApi.saveShop, {
    body: { enabled: true },
    branchId: company.branchId,
  })

  await page.goto('/settings/guest-ordering')
  const pages = page.getByRole('list', { name: 'A page for each brand' })
  await expect(pages.getByRole('img', { name: 'Code of Burger Yard' })).toBeVisible()
  await expectGoodPage(page)

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await phone.goto(`/order/${company.branchId}?brand=${brand}`)
  await expect(phone.getByRole('heading', { name: 'Burger Yard' })).toBeVisible()
  // The brand's own menu has no dishes yet, so none of the other brand's are offered under its name.
  await expect(phone.getByText('Latte')).toHaveCount(0)
})
