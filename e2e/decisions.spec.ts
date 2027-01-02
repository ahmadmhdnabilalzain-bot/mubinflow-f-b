import { identityApi, ledgerApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

/** A venue with an office that has owed 840 dirhams since November. */
async function owedVenue(page: Page) {
  await signUp(page)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  const id = crypto.randomUUID()
  await api(page.request, ledgerApi.saveHouseAccount, {
    params: { id },
    body: { name: 'Creek Offices', limitFils: 500_000, termsDays: 14 },
  })
  await api(page.request, ledgerApi.addOpeningCharge, {
    params: { id },
    body: { number: 'OLD-7', date: '2026-11-01', amountFils: 84_000 },
  })
}

test('an owner sees what is worth doing first, opens it, or leaves it until tomorrow', async ({ page }) => {
  await owedVenue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const three = page.getByTestId('three-things')
  await expect(three).toContainText('Creek Offices is late paying')
  await expect(three).toContainText(/AED\s840\.00 overdue/)
  await expectGoodPage(page)

  await three.getByRole('link', { name: 'Open customer accounts' }).click()
  await expect(page).toHaveURL(/\/money\/customer-accounts$/)

  await page.goto('/')
  await useArabic(page)
  await page.goto('/')
  await expect(three).toContainText('Creek Offices')
  await expectGoodPage(page)
  await three.getByRole('button', { name: 'ليس اليوم' }).click()
  await expect(three).toHaveCount(0)
})
