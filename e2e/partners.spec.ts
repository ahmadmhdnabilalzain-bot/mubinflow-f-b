import { identityApi, ledgerApi, partnersApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const month = new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 7)

test('an owner adds partners, pays one and reads the month’s statement', async ({ page }) => {
  await signUp(page)
  await page.goto('/money/partners')
  await expect(page.getByText('No partners yet')).toBeVisible()
  await page.getByRole('button', { name: 'Add a partner' }).first().click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Name').fill('Ali')
  await form.getByLabel('Share in %').fill('60')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /Ali.*60%/ })).toBeVisible()
  await page.getByRole('button', { name: 'Add a partner' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Sara')
  await page.getByRole('dialog').getByLabel('Share in %').fill('50')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Together the partners would hold more than the whole business.')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'Ali', exact: true }).click()
  await page.getByRole('button', { name: 'Record money' }).click()
  await page.getByRole('dialog').getByLabel('Amount').fill('500')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  const statement = page.getByRole('region', { name: 'Statement of Ali' })
  await expect(statement.getByText(/Paid to the partner · Bank/)).toBeVisible()
  await expect(statement.getByText('Books not closed yet')).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`a partner sees only their own statement, on a phone, in ${lang}`, async ({ page }) => {
    const { branchId } = await signUp(page)
    const password = 'correct horse battery'
    const email = `partner-${crypto.randomUUID().slice(0, 8)}@example.com`
    const user = await api(page.request, identityApi.createUser, {
      body: {
        name: 'Ali',
        email,
        password,
        roles: [{ branchId: null, builtinRole: 'partner', roleId: null }],
      },
    })
    const ali = await api(page.request, partnersApi.add, {
      body: { name: 'Ali', shareBp: 6000, userId: user.id, fromMonth: month },
    })
    const accounts = await api(page.request, ledgerApi.accounts)
    await api(page.request, ledgerApi.addExpense, {
      body: {
        date: `${month}-01`,
        accountId: accounts.find((a) => a.code === '6100')?.id ?? '',
        grossFils: 100_000,
        paidFrom: 'bank',
        branchId,
      },
    })
    await api(page.request, partnersApi.pay, {
      params: { id: ali.id },
      body: { date: `${month}-01`, kind: 'paid_out', amountFils: 25_000, money: 'bank' },
    })
    await page.goto('/money/partners')
    await page.getByRole('button', { name: 'Ali', exact: true }).click()
    await expect(page.getByRole('table').last()).toBeVisible()
    if (lang === 'ar') await useArabic(page)
    await page.reload()
    await expectGoodPage(page)

    await page.context().clearCookies()
    await api(page.request, identityApi.login, { body: { email, password } })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/money/my-share')
    await expect(page.getByRole('table')).toBeVisible()
    await expectGoodPage(page)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/share-${lang}.png` })
  })
}
