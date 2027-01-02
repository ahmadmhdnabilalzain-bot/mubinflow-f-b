import { inboxApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const WORDS = { en: 'Link my number', ar: 'ربط رقمي' }

for (const lang of ['en', 'ar'] as const) {
  test(`a person gets a code to link their own WhatsApp (${lang})`, async ({ page }) => {
    const owner = await signUp(page)
    await api(page.request, inboxApi.saveAccount, {
      params: { branchId: owner.branchId },
      body: { channel: 'whatsapp', provider: 'test', appSecret: 'secret', phoneNumberId: `77${Date.now()}` },
    })
    if (lang === 'ar') await useArabic(page)
    await page.goto('/account')
    await page.getByRole('button', { name: WORDS[lang] }).click()
    await expect(page.getByRole('status').filter({ hasText: /link \d{8}/ })).toBeVisible()
    await expectGoodPage(page)
  })
}
