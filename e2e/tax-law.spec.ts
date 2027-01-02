import { identityApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const texts = {
  en: {
    staffMeal: 'VAT on a bill paid as a staff meal',
    freeZone: 'Is the business a Qualifying Free Zone Person?',
    pickup: 'Alcohol on orders by phone or website that the guest collects',
    recipient: 'Recipient (name, if known)',
    what: 'What was given',
    value: 'Your cost, before VAT',
    record: 'Record',
    above: 'above AED 500.00',
    cash: 'for one purchase: the VAT on it cannot be claimed',
  },
} as const

// The questions and warnings the tax rules added, each where the owner meets it.
for (const lang of ['en', 'ar'] as const) {
  test(`what the rules leave open is asked, and gifts are recorded (${lang})`, async ({ page }) => {
    test.setTimeout(90_000)
    if (lang === 'ar') await useArabic(page)
    await signUp(page, { alcoholLicensed: true })
    await api(page.request, identityApi.updateCompany, {
      body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
    })
    const say = (en: string, ar: string) => (lang === 'en' ? en : ar)

    await page.goto('/settings/charges')
    const staffMeal = page.getByLabel(
      say(texts.en.staffMeal, 'ضريبة القيمة المضافة على فاتورة مسددة كوجبة موظف'),
    )
    await staffMeal.selectOption('none')
    await page.reload()
    await expect(staffMeal).toHaveValue('none')
    await expectGoodPage(page)

    await page.goto('/money/vat')
    await page.getByLabel(say(texts.en.recipient, 'المستلم (الاسم إن عُرف)')).fill('Omar')
    await page.getByLabel(say(texts.en.what, 'ما الذي قُدّم')).fill('Cake')
    await page.getByLabel(say(texts.en.value, 'تكلفته عليك قبل الضريبة')).fill('600')
    await page.getByRole('button', { name: say(texts.en.record, 'تسجيل'), exact: true }).click()
    await expect(page.getByRole('cell', { name: 'Cake' })).toBeVisible()
    await expect(page.getByText(say(texts.en.above, 'أكثر من')).first()).toBeVisible()
    await expectGoodPage(page)

    await page.goto('/money/accounts')
    await page.getByRole('tab', { name: say('Corporate tax', 'ضريبة الشركات') }).click()
    const freeZone = page.getByLabel(say(texts.en.freeZone, 'هل النشاط شخص مؤهل في منطقة حرة؟'))
    await freeZone.selectOption('yes')
    await expect(page.getByText(say('needs audited accounts', 'حسابات مدققة')).first()).toBeVisible()
    await expectGoodPage(page)

    await page.goto('/compliance/alcohol')
    const pickup = page.getByLabel(
      say(texts.en.pickup, 'الكحول في طلبات الهاتف أو الموقع التي يستلمها الضيف'),
    )
    await pickup.selectOption('block')
    await page
      .getByRole('button', { name: say('Save licence terms', 'حفظ شروط الترخيص'), exact: true })
      .click()
    await page.reload()
    await expect(pickup).toHaveValue('block')
    await expectGoodPage(page)
  })
}

test('a large cash purchase is warned about before it is recorded', async ({ page }) => {
  await signUp(page)
  await page.goto('/money/expenses')
  await page.getByRole('button', { name: 'Add expense' }).first().click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Amount paid').fill('100001')
  await form.getByRole('button', { name: 'Bank', exact: true }).click()
  await expect(form.getByText(texts.en.cash)).toHaveCount(0)
  await form.getByRole('button', { name: 'Safe', exact: false }).click()
  await expect(form.getByText(texts.en.cash)).toBeVisible()
})
