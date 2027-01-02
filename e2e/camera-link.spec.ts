import { expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const WORDS = {
  en: {
    add: 'Add a camera',
    name: 'Camera',
    address: 'Address',
    save: 'Save',
    bad: 'Take the user name and password out',
  },
  ar: {
    add: 'إضافة كاميرا',
    name: 'الكاميرا',
    address: 'العنوان',
    save: 'حفظ',
    bad: 'أزيلوا اسم المستخدم وكلمة المرور',
  },
}

for (const lang of ['en', 'ar'] as const) {
  test(`the owner writes the camera address (${lang})`, async ({ page }) => {
    const x = WORDS[lang]
    await signUp(page)
    if (lang === 'ar') await useArabic(page)
    await page.goto('/settings/alerts')
    const card = page.locator('form').filter({ has: page.getByRole('button', { name: x.add }) })
    await card.getByRole('button', { name: x.add }).click()
    await card.getByLabel(x.name, { exact: true }).fill('Till')
    await card.getByLabel(x.address, { exact: true }).fill('http://admin:pw@nvr.local/play?from=[start]')
    await card.getByRole('button', { name: x.save, exact: true }).click()
    await expect(page.getByText(x.bad).first()).toBeVisible()
    await card.getByLabel(x.address, { exact: true }).fill('http://nvr.local/play?from=[start]')
    await card.getByRole('button', { name: x.save, exact: true }).click()
    await page.reload()
    await expect(card.getByLabel(x.address, { exact: true })).toHaveValue(
      'http://nvr.local/play?from=[start]',
    )
    await expectGoodPage(page)
  })
}

test('a drawer opening is one tap from the camera', async ({ page, context }) => {
  const owner = await signUp(page)
  const post = async (path: string, data: object, method: 'post' | 'put' = 'post') => {
    const response = await page.request[method](`/api${path}`, {
      data,
      headers: { 'x-branch-id': owner.branchId },
    })
    expect(response.ok()).toBe(true)
    return response
  }
  await post(
    '/insights/cameras',
    {
      cameras: [{ name: 'Till', pattern: 'http://127.0.0.1:9/play?from=[start]' }],
      minutesBefore: 2,
      minutesAfter: 3,
    },
    'put',
  )
  await page.goto('/money/shifts')
  await page.getByRole('link', { name: 'Open shift' }).click()
  await page.getByLabel('Cash in the drawer to start with').fill('200')
  await page.getByRole('button', { name: 'Open shift', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Shift 1/ })).toBeVisible()
  await page.getByRole('button', { name: /Open (the )?drawer/ }).click()
  await page
    .getByRole('dialog')
    .getByLabel(/Reason|Why/)
    .fill('Change for a guest')
  await page.getByRole('dialog').getByRole('button', { name: /Open/ }).click()
  await page.goto('/money/shifts')
  await page.getByRole('table').getByRole('row').nth(1).click()
  const opened = context.waitForEvent('page')
  await page.getByRole('dialog').getByRole('button', { name: 'Camera' }).first().click()
  const tab = await opened
  await expect.poll(() => tab.url()).not.toBe('about:blank')
})
