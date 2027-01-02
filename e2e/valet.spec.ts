import { nightlifeApi, valetApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const LOUNGE = { venueTypes: ['lounge' as const] }

test('a car is taken in, asked for from the guest’s phone and handed back', async ({ page, browser }) => {
  await signUp(page, LOUNGE)
  await page.goto('/pos/valet')
  await page.getByLabel('Plate').fill('Dubai A 12345')
  await page.getByLabel('Make and colour').fill('White Patrol')
  await page.getByRole('button', { name: 'Take the car in' }).click()
  const code = page.getByRole('dialog', { name: 'Car 1' })
  const url = (await code.getByRole('link').getAttribute('href')) ?? ''
  await expectGoodPage(page)
  await code.getByRole('button', { name: 'Close' }).click()

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const guest = await context.newPage()
  await guest.goto(new URL(url).pathname)
  await expect(guest.getByText('Your car is parked')).toBeVisible()
  await expectGoodPage(guest)
  await guest.getByRole('button', { name: 'Bring my car' }).click()
  await expect(guest.getByText('We are bringing your car')).toBeVisible()

  const car = page.locator('[data-car="1"]')
  await expect(car).toContainText('Asked for')
  await car.getByRole('button', { name: 'At the door' }).click()
  await expect(guest.getByText('Your car is at the door')).toBeVisible({ timeout: 15_000 })
  await car.getByRole('button', { name: 'Given back' }).click()
  await expect(car).toHaveCount(0)
  await context.close()

  await useArabic(page)
  await page.goto('/pos/valet')
  await expect(page.getByText('لا سيارات لدى الصف')).toBeVisible()
  await expectGoodPage(page)
})

for (const lang of ['en', 'ar'] as const) {
  test(`a guest leaves their car overnight and is offered a ride (${lang})`, async ({ page, browser }) => {
    const company = await signUp(page, { venueTypes: ['lounge'] })
    const { branchId } = company
    const { settings } = await api(page.request, nightlifeApi.settings, { branchId })
    await api(page.request, nightlifeApi.saveSettings, {
      body: { ...settings, taxiPhone: '800 4 8294' },
      branchId,
    })
    const car = await api(page.request, valetApi.park, { body: { plate: 'AD 5 900' }, branchId })

    const guest = await (await browser.newContext()).newPage()
    if (lang === 'ar') await useArabic(guest)
    await guest.goto(new URL(car.url).pathname)
    await expect(guest.getByRole('link', { name: /800 4 8294/ })).toBeVisible()
    await guest
      .getByRole('button', { name: lang === 'ar' ? 'أترك سيارتي هنا الليلة' : 'I leave my car here tonight' })
      .click()
    await expect(guest.getByRole('status')).toHaveText(
      lang === 'ar' ? 'سيارتك تبقى لدينا الليلة' : 'Your car stays with us tonight',
    )
    await expectGoodPage(guest)
    await guest.context().close()

    if (lang === 'ar') await useArabic(page)
    await page.goto('/pos/valet')
    await expect(page.locator(`[data-car="${car.number}"]`)).toContainText(
      lang === 'ar' ? 'تبيت هنا' : 'Staying overnight',
    )
    await expectGoodPage(page)
  })
}
