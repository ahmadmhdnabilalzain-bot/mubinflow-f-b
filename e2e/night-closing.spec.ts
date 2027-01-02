import { nightlifeApi, orderingApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockNightVenue } from './support/night.ts'

const CLUB = { venueTypes: ['nightclub' as const], alcoholLicensed: true }

test('closing a drawer names the open tabs, an empty tab is closed and the terminal is not forgotten', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const company = await signUp(page, CLUB)
  const { branchId } = company
  const { menu } = await stockNightVenue(company)
  const open = (name: string, code: string) =>
    api(page.request, nightlifeApi.openTab, {
      body: { name, card: { amountFils: 30_000, approvalCode: code } },
      branchId,
    })
  const served = await open('Samir', 'B777')
  await api(page.request, orderingApi.addLines, {
    params: { id: served.orderId },
    body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
    branchId,
  })
  await open('Nobody', 'A12345')

  await page.goto('/pos/bar')
  await page.getByRole('button', { name: /Nobody/ }).click()
  // The server does it, and the answer never reaches the till.
  await page.route('**/api/nightlife/tabs/*/close', async (route) => {
    await route.fetch()
    await route.abort()
  })
  await page.getByRole('button', { name: 'Close the empty tab' }).click()
  await page.reload()
  const owed = page.getByRole('alert').filter({ hasText: 'On the card terminal' })
  await expect(owed).toContainText(/Release AED\s300\.00 \(code A12345\)/)
  await expectGoodPage(page)
  // It is there on the till as well, until somebody says it is done.
  await page.goto('/pos/till')
  await expect(owed).toContainText(/code A12345/)
  await owed.getByRole('button', { name: 'Done on the terminal' }).click()
  await expect(owed).toHaveCount(0)
  await page.goto('/pos/bar')
  await expect(page.getByRole('button', { name: /Nobody/ })).toHaveCount(0)
  await expect(owed).toHaveCount(0)

  await page.goto('/pos/shift')
  await page.getByLabel('Cash in the drawer to start with').fill('0')
  await page.getByRole('button', { name: 'Open shift', exact: true }).click()
  await page.getByRole('button', { name: 'Close shift', exact: true }).click()
  await expect(page.getByRole('alert').first()).toContainText(
    /Samir.*AED\s300\.00 held on card \(code B777\)/,
  )
  await page.getByRole('button', { name: 'I have counted' }).click()
  await page.getByRole('button', { name: 'Close shift', exact: true }).click()
  await expect(page.getByText(/Tabs are still open tonight/).first()).toBeVisible()
  await page.getByLabel(/The night is not over/).check()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Close shift', exact: true }).click()
  await expect(page.getByRole('heading', { name: /is closed/ })).toBeVisible()

  await useArabic(page)
  await page.goto('/pos/bar')
  await page.getByRole('button', { name: /Samir/ }).click()
  await page.getByRole('button', { name: 'غادر دون دفع' }).click()
  await expect(page.getByRole('dialog')).toContainText('B777')
  await expectGoodPage(page)
})
