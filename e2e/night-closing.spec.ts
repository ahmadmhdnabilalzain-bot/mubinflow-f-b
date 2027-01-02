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
  await page.getByRole('button', { name: 'Close the empty tab' }).click()
  const terminal = page.getByRole('dialog', { name: 'On the card terminal' })
  await expect(terminal).toContainText(/Release AED\s300\.00 \(code A12345\)/)
  await expectGoodPage(page)
  await terminal.getByRole('button', { name: 'I have done it' }).click()
  await expect(page.getByRole('button', { name: /Nobody/ })).toHaveCount(0)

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
