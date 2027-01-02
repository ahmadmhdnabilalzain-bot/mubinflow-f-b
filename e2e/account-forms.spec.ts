import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

/** Each venue brings its own accounts: the forms are drawn from what each company declares. */

const WORDS = {
  en: {
    add: 'Add a courier',
    company: 'Courier company',
    secret: 'Client secret',
    untried: 'Not yet tried with a real account',
    addApp: 'Add an app',
    arrive: 'How orders arrive',
    through: 'Connected through',
    webhook: 'Webhook secret',
    save: 'Save',
  },
  ar: {
    add: 'إضافة شركة توصيل',
    company: 'شركة التوصيل',
    secret: 'سر العميل',
    untried: 'لم تُجرَّب بعد بحساب حقيقي',
    addApp: 'إضافة تطبيق',
    arrive: 'كيف تصل الطلبات',
    through: 'الربط عبر',
    webhook: 'سر الإشعارات',
    save: 'حفظ',
  },
}

for (const lang of ['en', 'ar'] as const) {
  test(`a courier and a delivery app ask for their own keys (${lang})`, async ({ page }) => {
    const x = WORDS[lang]
    await signUp(page)
    if (lang === 'ar') await useArabic(page)

    await page.goto('/drivers?tab=couriers')
    await page.getByRole('button', { name: x.add }).first().click()
    const courier = page.getByRole('dialog')
    await courier.getByLabel(x.company).selectOption('quiqup')
    await expect(courier.getByLabel(x.secret)).toHaveAttribute('type', 'password')
    await expect(courier.getByText(x.untried)).toBeVisible()
    await expectGoodPage(page)
    // A company that takes only partners offers nothing to fill in, and nothing to save.
    await courier.getByLabel(x.company).selectOption('jeebly')
    await expect(courier.getByLabel(x.secret)).toHaveCount(0)
    await expect(courier.getByRole('button', { name: x.save })).toBeDisabled()

    await page.goto('/delivery-apps?tab=setup')
    await page.getByRole('button', { name: x.addApp }).first().click()
    const app = page.getByRole('dialog')
    await app.getByLabel(x.arrive).selectOption('connected')
    await app.getByLabel(x.through).selectOption('deliverect')
    await expect(app.getByLabel(x.webhook)).toHaveAttribute('type', 'password')
    await expectGoodPage(page)
  })
}
