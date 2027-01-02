import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { newSeller, signInToConsole } from './support/seller.ts'

test.describe.configure({ timeout: 90_000 })

const WORDS = {
  en: { confirm: 'I have read it', read: /Read by/, charges: 'Charges on the bill' },
  ar: { confirm: 'قرأته', read: /قرأه/, charges: 'الرسوم على الفاتورة' },
}

for (const lang of ['en', 'ar'] as const) {
  test(`the seller writes up a rule and a venue confirms reading it (${lang})`, async ({ page, browser }) => {
    const x = WORDS[lang]
    const title = `A new fee ${lang} ${Date.now()}`
    const seller = await (await browser.newContext()).newPage()
    await signInToConsole(seller, await newSeller())
    await seller.goto('/operator/messages')
    await seller.getByRole('button', { name: 'Write up a rule' }).click()
    const dialog = seller.getByRole('dialog')
    await dialog.getByLabel('Title in English').fill(title)
    await dialog.getByLabel('What changes, in English').fill('A fee changes.')
    await dialog.getByLabel('Title in Arabic').fill(title)
    await dialog.getByLabel('What changes, in Arabic').fill('يتغير رسم.')
    await dialog.getByLabel('Address of the official source').fill('https://example.gov.ae/rule')
    await dialog.getByLabel('Published on').fill('2027-01-01')
    await dialog.getByLabel('Applies from').fill('2027-02-01')
    await dialog.getByLabel('Charges on the bill').check()
    await dialog.getByRole('button', { name: 'Publish' }).click()
    await expect(seller.getByText(title)).toBeVisible()

    await signUp(page)
    if (lang === 'ar') await useArabic(page)
    await page.goto('/settings/rules')
    const rule = page.getByRole('region', { name: title })
    await expect(rule.getByRole('link', { name: x.charges })).toHaveAttribute('href', '/settings/charges')
    await expectGoodPage(page)
    await rule.getByRole('button', { name: x.confirm }).click()
    await expect(rule.getByText(x.read)).toBeVisible()
    await expectGoodPage(page)
  })
}
