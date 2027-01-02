import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const WORDS = {
  en: {
    tab: 'Phone',
    service: 'Telephone service',
    key: 'Auth token',
    person: 'Number of a person',
    save: 'Save',
    address: 'Address for the telephone service',
  },
  ar: {
    tab: 'الهاتف',
    service: 'خدمة الهاتف',
    key: 'رمز المصادقة',
    person: 'رقم الموظف',
    save: 'حفظ',
    address: 'العنوان الذي تعطونه لخدمة الهاتف',
  },
}

for (const lang of ['en', 'ar'] as const) {
  test(`the owner connects the telephone assistant (${lang})`, async ({ page }) => {
    const x = WORDS[lang]
    await signUp(page)
    if (lang === 'ar') await useArabic(page)
    await page.goto('/settings/messages')
    await page.getByRole('tab', { name: x.tab }).click()
    await page.getByLabel(x.service).selectOption('twilio')
    await page.getByLabel(x.key).fill('secret-token')
    await page.getByLabel(x.person).fill('050 111 2222')
    await page.getByRole('button', { name: x.save, exact: true }).last().click()
    await expect(page.getByLabel(x.address)).toHaveValue(/\/api\/inbox\/voice\//)
    // The key is kept and not shown again.
    await expect(page.getByLabel(x.key)).toHaveValue('')
    await expectGoodPage(page)
  })
}
