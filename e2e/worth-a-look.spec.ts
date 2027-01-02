import { paymentsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const WORDS = {
  en: { kind: 'Drawer opened without a sale', add: 'Add their side', side: 'Their side', save: 'Save' },
  ar: { kind: 'فتح الدرج دون بيع', add: 'إضافة روايته', side: 'روايته', save: 'حفظ' },
}

for (const lang of ['en', 'ar'] as const) {
  test(`a fact is shown with the person's side added (${lang})`, async ({ page }) => {
    const x = WORDS[lang]
    const owner = await signUp(page)
    const branchId = owner.branchId
    await api(page.request, paymentsApi.openShift, {
      body: { drawer: 'Till 1', floatFils: 20_000 },
      branchId,
    })
    await api(page.request, paymentsApi.drawer, {
      body: { kind: 'no_sale', amountFils: 0, reason: 'Change for a guest' },
      branchId,
    })
    if (lang === 'ar') await useArabic(page)
    await page.goto('/worth-a-look')
    const fact = page.getByRole('article', { name: x.kind })
    await expect(async () => {
      await page.reload()
      await expect(fact).toBeVisible({ timeout: 2_000 })
    }).toPass()
    await fact.getByRole('button', { name: x.add }).click()
    await page.getByRole('dialog').getByLabel(x.side).fill('A guest asked for coins.')
    await page.getByRole('dialog').getByRole('button', { name: x.save }).click()
    await expect(fact).toContainText('A guest asked for coins.')
    await expectGoodPage(page)
  })
}
