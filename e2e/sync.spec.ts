import { catalogApi, identityApi } from '@mubinflow/contracts'
import { createCable } from '../apps/api/test/cable.ts'
import { api, expect, expectGoodPage, openFromMenu, signUp, test, useArabic } from './support/fixtures.ts'
import { addClash, addDish } from './support/stock-dish.ts'

test('a venue gets its own server, works without internet and everything arrives afterwards', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000)
  const cloudPort = Number(new URL(baseURL ?? '').port)
  const cable = await createCable(cloudPort)
  const owner = await signUp(page)

  await page.goto('/settings/servers')
  await expect(page.getByRole('row', { name: /Marina.*In the cloud/ })).toBeVisible()
  await page.getByRole('button', { name: 'Connect a server' }).click()
  await page.getByLabel('Name of the computer').fill('Office PC')
  await page.getByRole('button', { name: 'Get the code' }).click()
  const code = (await page.getByTestId('server-code').innerText()).trim()
  await page.getByRole('button', { name: 'Close' }).last().click()
  await expect(page.getByRole('row', { name: /Office PC.*Waiting for its code/ })).toBeVisible()

  // The new computer in the venue.
  const context = await browser.newContext({ baseURL: `http://localhost:${cloudPort + 1}` })
  const venue = await context.newPage()
  await venue.goto('/')
  await expect(venue.getByRole('heading', { name: 'Connect this server' })).toBeVisible()
  await expectGoodPage(venue)
  await venue.getByRole('button', { name: 'Connect' }).click()
  await expect(venue.getByText('This is not an address.')).toBeVisible()
  await expect(venue.getByText('The code has 10 letters and numbers.')).toBeVisible()
  await venue.getByLabel('Cloud address').fill(cable.url)
  await venue.getByLabel('Code').fill('AAAAA-AAAAA')
  await venue.getByRole('button', { name: 'Connect' }).click()
  await expect(venue.getByText('This code is not right or has expired.')).toBeVisible()
  await venue.getByLabel('Code').fill(code)
  await venue.getByRole('button', { name: 'Connect' }).click()
  await expect(venue.getByRole('heading', { name: 'This server is ready' })).toBeVisible({ timeout: 20_000 })
  await venue.getByRole('link', { name: 'Sign in' }).click()
  await venue.getByLabel('Email').fill(owner.email)
  await venue.getByLabel('Password').fill(owner.password)
  await venue.getByRole('button', { name: 'Sign in' }).click()
  await expect(venue.getByRole('heading', { name: 'Hello Huda' })).toBeVisible()
  await expect(page.getByRole('row', { name: /Office PC.*Connected/ })).toBeVisible()

  // The accounts of the company are kept in the cloud. The venue says so and points there.
  const venueMenu = venue.getByRole('navigation', { name: 'Menu' })
  await venueMenu.getByRole('button', { name: 'Money' }).click()
  await expect(venueMenu.getByRole('link', { name: 'Invoices' })).toBeVisible()
  await expect(venueMenu.getByRole('link', { name: 'Am I making money?' })).toHaveCount(0)
  await venue.goto('/money/profit')
  await expect(venue.getByText('This is done in the cloud')).toBeVisible()
  await expect(venue.getByRole('link', { name: 'Open in the cloud' })).toHaveAttribute(
    'href',
    /\/money\/profit$/,
  )
  // Keys of WhatsApp and SMS are kept in the cloud too. The phone system is connected here.
  await venue.goto('/settings/messages')
  await expect(venue.getByText('WhatsApp and SMS are connected in the cloud')).toBeVisible()
  await expect(venue.getByLabel('Access token')).toHaveCount(0)
  await venue.goto('/')

  cable.unplug()
  await expect(venue.getByText('No internet. Keep working')).toBeVisible()
  await expect(page.getByRole('row', { name: /Office PC.*Not connected.*Last seen/ })).toBeVisible()

  // The venue goes on.
  await openFromMenu(venue, 'Settings', 'Tills and screens')
  await venue.getByRole('button', { name: 'Add screen' }).click()
  await venue.getByLabel('Name').fill('Bar till')
  await venue.getByRole('button', { name: 'Next' }).click()
  await expect(venue.getByTestId('pairing-code')).toBeVisible()

  // The cloud shows what it has and changes nothing.
  await page.goto('/settings/devices')
  await expect(page.getByText('This venue is not connected. You see its last records')).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Add screen' }).click()
  await page.getByLabel('Name').fill('Terrace till')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('The venue is not connected right now. Nothing was changed.')).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()

  cable.plugIn()
  await expect(venue.getByText('No internet. Keep working')).toHaveCount(0, { timeout: 15_000 })
  await page.goto('/settings/devices')
  await expect(page.getByRole('row', { name: /Bar till/ })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('This venue is not connected')).toHaveCount(0)
  await expect(page.getByText('Terrace till')).toHaveCount(0)

  // And back to the cloud.
  await page.goto('/settings/servers')
  await page.getByRole('button', { name: 'Move to the cloud' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Move to the cloud' }).click()
  await expect(page.getByRole('row', { name: /Marina.*In the cloud/ })).toBeVisible({ timeout: 20_000 })
  await expect(venue.getByText('This branch runs in the cloud now.')).toBeVisible({ timeout: 15_000 })
  const me = await api(page.request, identityApi.me)
  expect(me.branches[0]?.runMode).toBe('cloud')
  await context.close()
  await cable.close()
})

for (const lang of ['en', 'ar'] as const) {
  test(`the servers page is accessible and fits a phone (${lang})`, async ({ page }) => {
    if (lang === 'ar') await useArabic(page)
    await signUp(page)
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      await page.goto('/settings/servers')
      await expect(page.getByRole('row').nth(1)).toBeVisible()
      await expectGoodPage(page)
      await page.getByRole('row').nth(1).getByRole('button').click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await expectGoodPage(page)
    }
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`a clash reads as dish, price and place, and either version can be chosen, in ${lang}`, async ({
    page,
  }) => {
    if (lang === 'ar') await useArabic(page)
    const { companyId, branchId } = await signUp(page)
    const dish = addDish(companyId, 'Karak tea', 'شاي كرك', 5_000)
    addClash(companyId, dish, { price_fils: 5_000 }, { price_fils: 4_800 })

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/settings/servers')
    const words =
      lang === 'en'
        ? { title: 'Dish or product: Karak tea', field: 'Price', use: 'Use this one', now: 'Used now' }
        : { title: 'صنف: شاي كرك', field: 'السعر', use: 'اعتمد هذا', now: 'المعتمد الآن' }
    await expect(page.getByText(words.title)).toBeVisible()
    await expect(page.getByText(words.field, { exact: true }).first()).toBeVisible()
    await expect(page.getByText(/48[.٫]00/)).toBeVisible()
    await expect(page.getByText(words.now)).toBeVisible()
    await expectGoodPage(page)
    await page.getByRole('button', { name: words.use }).click()
    await expect(page.getByText(words.title)).toHaveCount(0)
    const menu = await api(page.request, catalogApi.listItems, { branchId })
    expect(menu.find((i) => i.id === dish)?.priceFils).toBe(4_800)
  })
}
