import { bakeryApi, paymentsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const WORDS = {
  en: {
    order: 'New order',
    name: 'Name',
    item: 'Add an item',
    design: 'Design and wishes',
    deposit: 'Deposit',
    save: 'Save order',
    not: 'Not saved',
    resume: 'Continue',
  },
  ar: {
    order: 'طلب جديد',
    name: 'الاسم',
    item: 'إضافة صنف',
    design: 'التصميم والملاحظات',
    deposit: 'العربون',
    save: 'حفظ الطلب',
    not: 'لم يُحفظ',
    resume: 'متابعة',
  },
} satisfies Record<'en' | 'ar', Record<string, string>>

for (const language of ['en', 'ar'] as const) {
  test(`a cake order typed without a connection is not lost (${language})`, async ({ page, context }) => {
    const words = WORDS[language]
    const company = await signUp(page, { venueTypes: ['bakery'] })
    const { menu } = await stockVenue(company)
    const branchId = company.branchId
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    if (language === 'ar') await useArabic(page)
    await page.goto('/bakery')
    await page.getByRole('button', { name: words.order, exact: true }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(words.name, { exact: true }).fill('Mariam')
    await dialog.getByLabel(words.item).selectOption(menu.items.margherita ?? '')
    await dialog.getByLabel(words.design).fill('Gold writing')
    await dialog.getByLabel(words.deposit, { exact: true }).fill('20')
    await context.setOffline(true)
    await dialog.getByRole('button', { name: words.save }).click()
    await expect(dialog.getByRole('alert')).toContainText(words.not)
    await expectGoodPage(page)

    // The panel is closed and the page loaded again while the line is still down.
    await page.route('**/api/segments/bakery/orders/*', (route) => route.abort())
    await page.keyboard.press('Escape')
    await context.setOffline(false)
    await page.reload()
    await page.getByRole('button', { name: words.resume }).click()
    await expect(dialog.getByLabel(words.name, { exact: true })).toHaveValue('Mariam')
    await expect(dialog.getByLabel(words.design)).toHaveValue('Gold writing')
    await expect(dialog.getByLabel(words.deposit, { exact: true })).toHaveValue('20.00')
    await page.unrouteAll({ behavior: 'wait' })
    await dialog.getByRole('button', { name: words.save }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: words.resume })).toHaveCount(0)
    const orders = await api(page.request, bakeryApi.orders, { branchId })
    expect(JSON.stringify(orders).match(/Mariam/g)).toHaveLength(1)
  })
}
