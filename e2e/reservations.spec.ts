import { BookingRules, floorApi, guestsApi, paymentsApi, reservationsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { pickDay } from './support/booking.ts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

// The branch's day: it starts at 05:00 in the UAE, which is 01:00 UTC.
const dayFrom = (days: number) =>
  new Date(Date.now() + (days * 24 - 1) * 3_600_000).toISOString().slice(0, 10)
/** Set MF_LOOK to a folder to keep pictures of these journeys and look at them. */
const look = async (page: Page, name: string) => {
  if (process.env.MF_LOOK) await page.screenshot({ path: `${process.env.MF_LOOK}/${name}.png` })
}

const today = () => dayFrom(0)
const tomorrow = () => dayFrom(1)

async function venue(page: Page) {
  const owner = await signUp(page)
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', nameAr: 'الصالة', count: 4, seats: 4 }] },
    branchId: owner.branchId,
  })
  return owner
}

const day = (page: Page, branchId: string, date = today()) =>
  api(page.request, reservationsApi.day, { query: { date }, branchId })

test('a host takes a phone booking, seats it, and looks after walk-ins and the waiting list', async ({
  page,
}) => {
  await venue(page)
  await page.goto('/host')
  await expect(page.getByText('No bookings for this day')).toBeVisible()

  await page.getByRole('button', { name: 'New booking' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '4', exact: true }).click()
  await dialog.getByLabel('Another time').fill('20:00')
  await dialog.getByRole('button', { name: 'Book table' }).click()
  await expect(dialog.getByText('Enter the guest’s name.')).toBeVisible()
  await dialog.getByLabel('Name').fill('Omar')
  await dialog.getByLabel('Phone').fill('050 123 4567')
  await dialog.getByRole('button', { name: 'Book table' }).click()
  const row = page.locator('[data-reservation="Omar"]')
  await expect(row).toContainText('20:00')
  await expect(row).toContainText('4 guests')

  await row.getByRole('button', { name: 'Arrived' }).click()
  await row.getByRole('button', { name: 'Seat' }).click()
  await expect(row).toContainText('Seated')

  await page.getByRole('button', { name: 'Walk-in', exact: true }).click()
  await expect(dialog.getByRole('status')).toContainText('A table is free now')
  await dialog.getByRole('button', { name: 'Seat now' }).click()
  await expect(page.locator('[data-reservation="Walk-in"]')).toContainText('Seated')

  await page.getByRole('button', { name: 'Walk-in', exact: true }).click()
  await dialog.getByLabel('Name').fill('Layla')
  await dialog.getByLabel('Phone').fill('0501112222')
  await dialog.getByRole('button', { name: 'Add to waiting list' }).click()
  const waiting = page.locator('[data-reservation="Layla"]')
  await waiting.getByRole('button', { name: 'Table ready' }).click()
  await expect(waiting).toContainText('Table ready')

  await row.getByRole('button', { name: 'Finished' }).click()
  await expect(row).toContainText('Gone')

  await page.getByRole('button', { name: 'Floor', exact: true }).click()
  await expect(page.getByRole('button', { name: /In use, free about/ })).toHaveCount(1)
})

test('a booking is moved by dragging it on the timeline, and a no-show shows in the report', async ({
  page,
}) => {
  const { branchId } = await venue(page)
  const booked = await api(page.request, reservationsApi.book, {
    body: { date: today(), time: '19:00', partySize: 2, name: 'Sami', phone: '0505550000' },
    branchId,
  })
  await page.goto('/host')
  await page.getByRole('button', { name: 'Timeline' }).click()
  const block = page.getByRole('button', { name: /19:00 Sami/ })
  await block.evaluate((el) => el.scrollIntoView({ inline: 'center', block: 'nearest' }))
  const box = await block.boundingBox()
  if (!box) throw new Error('no block')
  // One hour later and one table down.
  await page.mouse.move(box.x + 20, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 132, box.y + box.height / 2 + 56, { steps: 10 })
  await page.mouse.up()
  await expect(page.getByText('Booking moved').first()).toBeVisible()
  const moved = (await day(page, branchId)).reservations[0]
  expect(new Date(moved?.at ?? 0).getTime() - new Date(booked.at).getTime()).toBe(3_600_000)
  expect(moved?.tableIds).not.toEqual(booked.tableIds)

  await page.getByRole('button', { name: /20:00 Sami/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'No-show' }).click()
  await page.goto('/reports/reservations')
  await page.getByLabel('To').fill(tomorrow())
  await expect(page.getByText('100%')).toBeVisible()
  await expect(page.getByRole('row', { name: /Sami/ })).toContainText('No-show')
})

test('a guest pays the deposit on their own phone and the host sees it', async ({ page, browser }) => {
  const { branchId } = await venue(page)
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  await api(page.request, reservationsApi.saveRules, {
    body: BookingRules.parse({
      online: true,
      deposits: [
        { minParty: 2, depositPerGuestFils: 5_000, noShowFeePerGuestFils: 4_000, lateCancelHours: 24 },
      ],
    }),
    branchId,
  })
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const guest = await phone.newPage()
  await guest.goto(`/book/${branchId}`)
  await expect(guest.getByTestId('deposit-terms')).toContainText(/AED\s100\.00/)
  await pickDay(guest, tomorrow())
  await guest.getByRole('button', { name: '20:00', exact: true }).click()
  await guest.getByLabel('Name').fill('Mariam')
  await guest.getByLabel('Phone').fill('0501239999')
  await guest.getByRole('button', { name: 'Book my table' }).click()
  await guest.getByRole('button', { name: /^Pay deposit AED\s100\.00$/ }).click()
  // The practice payment page of the built-in gateway.
  await guest.getByRole('button', { name: /^Pay/ }).click()
  await expect(guest.getByTestId('deposit')).toContainText(/Deposit paid: AED\s100\.00/)
  await phone.close()

  await page.goto(`/host?date=${tomorrow()}`)
  await page.locator('[data-reservation="Mariam"]').getByText('Mariam').click()
  await expect(page.getByRole('dialog')).toContainText(/Deposit paid\s*AED\s100\.00/)
})

test('an owner connects the practice booking site and the host sees its booking, in Arabic too', async ({
  page,
}) => {
  const { branchId } = await venue(page)
  await api(page.request, reservationsApi.saveRules, { body: BookingRules.parse({ online: true }), branchId })
  await page.goto('/settings/bookings')
  await page.getByLabel('Name of the site').fill('Table Finder')
  await page.getByLabel('Type').selectOption('practice')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByText('It is not shown again.', { exact: false })).toBeVisible()
  const site = page.getByRole('region', { name: 'Table Finder' })
  await expect(site).toContainText('/api/reservations/channel/')
  await site.getByRole('button', { name: 'Make a practice booking' }).click()
  await expect(page.getByText('A practice booking was made', { exact: false }).first()).toBeVisible()
  await site.scrollIntoViewIfNeeded()
  await look(page, 'en-desktop-booking-sites')
  await expectGoodPage(page)

  await page.goto(`/host?date=${tomorrow()}`)
  await expect(page.locator('[data-reservation="Practice guest"]')).toContainText('Table Finder')
  await page.goto('/reports/reservations')
  await page.getByLabel('To').fill(tomorrow())
  await expect(page.getByRole('row', { name: /Practice guest/ })).toContainText('Table Finder')

  await useArabic(page)
  await page.goto('/settings/bookings')
  await expect(page.getByRole('heading', { name: 'مواقع الحجز' })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('region', { name: 'Table Finder' }).scrollIntoViewIfNeeded()
  await look(page, 'ar-phone-booking-sites')
  await expectGoodPage(page)
})

test('a restaurant puts its booking page into its own website', async ({ page, browser }) => {
  const { branchId } = await venue(page)
  await api(page.request, reservationsApi.saveRules, { body: BookingRules.parse({ online: true }), branchId })
  await page.goto('/settings/bookings')
  const code = (await page.getByTestId('widget').innerText()).trim()
  expect(code).toContain(`/book/${branchId}`)

  // A website of its own, on another address, with the code pasted in.
  // The page faked here counts as on the internet while the server is on this computer, which a browser guards
  // against. A real website and a real server are both on the internet.
  const site = await (await browser.newContext({ permissions: ['local-network-access'] })).newPage()
  await site.route('http://127.0.0.1:9/', (route) =>
    route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>Palm</title>${code}` }),
  )
  await site.goto('http://127.0.0.1:9/')
  const widget = site.frameLocator('iframe')
  await pickDay(widget, tomorrow())
  await widget.getByRole('button', { name: '20:00', exact: true }).click()
  await widget.getByLabel('Name').fill('Framed')
  await widget.getByLabel('Phone').fill('0501230000')
  await widget.getByRole('button', { name: 'Book my table' }).click()
  await expect
    .poll(async () => (await day(page, branchId, tomorrow())).reservations.map((r) => r.name))
    .toContain('Framed')
})

test('a guest on the do-not-serve list is flagged at the host stand', async ({ page }) => {
  const { branchId } = await venue(page)
  const guest = await api(page.request, guestsApi.create, { body: { name: 'Omar', phones: ['0501234567'] } })
  await api(page.request, guestsApi.setStatus, {
    params: { id: guest.id },
    body: { vip: false, blockedReason: 'Left without paying' },
  })
  await api(page.request, reservationsApi.book, {
    body: { date: today(), time: '22:00', partySize: 2, name: 'Omar', phone: '0501234567' },
    branchId,
  })
  await page.goto('/host')
  const row = page.locator('[data-reservation="Omar"]')
  await expect(row).toContainText('Do not serve')
  await row.getByText('Omar').click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('do-not-serve list')
})

test('a guest books on their phone, changes the time and cancels', async ({ page, browser }) => {
  const { branchId } = await venue(page)
  await page.goto('/settings/bookings')
  await page.getByRole('switch', { name: 'Guests can book online' }).click()
  await page.getByRole('button', { name: 'Save booking rules' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
  const url = await page.getByTestId('booking-url').innerText()

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await phone.goto(url)
  await expect(phone.getByRole('heading', { level: 1, name: 'Palm Kitchen' })).toBeVisible()
  await pickDay(phone, tomorrow())
  await phone.getByRole('button', { name: '20:00' }).click()
  await phone.getByLabel('Name').fill('Noor')
  await phone.getByLabel('Phone').fill('0507654321')
  await expect(phone.getByRole('checkbox', { name: 'Send me offers and news' })).not.toBeChecked()
  await expectGoodPage(phone)
  await phone.getByRole('button', { name: 'Book my table' }).click()
  await expect(phone.getByText('Your table is booked')).toBeVisible()
  await phone.getByRole('link', { name: 'Change or cancel' }).click()
  await phone.getByRole('button', { name: 'Change time or guests' }).click()
  await phone.getByRole('button', { name: '21:00' }).click()
  await phone.getByRole('button', { name: 'Save new time' }).click()
  await expect(phone.getByText(/9:00\s?pm/i)).toBeVisible()
  // The same booking for the phone's wallet. No seller keys here, so it says it is a practice card.
  await expect(phone.getByRole('link', { name: 'Add to Google Wallet' })).toHaveAttribute(
    'href',
    /^https:\/\/pay\.google\.com\/gp\/v\/save\//,
  )
  await expect(phone.getByText('Practice card: no phone accepts it yet.')).toBeVisible()
  const download = phone.waitForEvent('download')
  await phone.getByRole('button', { name: 'Add to Apple Wallet' }).click()
  expect((await download).suggestedFilename()).toBe('booking.pkpass')
  await expectGoodPage(phone)
  await phone.getByRole('button', { name: 'Cancel booking' }).click()
  await phone.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).click()
  await expect(phone.getByText('This booking is cancelled.')).toBeVisible()
  const list = (await day(page, branchId, tomorrow())).reservations
  expect(list).toMatchObject([{ name: 'Noor', status: 'cancelled', source: 'web' }])
})

for (const lang of ['en', 'ar'] as const) {
  test(`reservation screens are accessible and fit a phone (${lang})`, async ({ page }) => {
    if (lang === 'ar') await useArabic(page)
    const { branchId } = await venue(page)
    await api(page.request, reservationsApi.saveRules, {
      body: BookingRules.parse({
        online: true,
        closedDates: [dayFrom(10)],
        deposits: [{ minParty: 6, depositPerGuestFils: 5000, noShowFeePerGuestFils: 10000 }],
        specialDays: [
          {
            name: 'Ramadan',
            from: '2027-02-08',
            to: '2027-03-09',
            periods: [{ name: 'Iftar', from: '18:15', to: '18:15', stayMinutes: 120 }],
          },
        ],
      }),
      branchId,
    })
    await api(page.request, reservationsApi.book, {
      body: {
        date: today(),
        time: '20:00',
        partySize: 4,
        name: 'عمر الفارسي',
        phone: '0501234567',
        notes: 'Window please',
        occasion: 'birthday',
      },
      branchId,
    })
    await api(page.request, reservationsApi.walkIn, { body: { partySize: 2 }, branchId })
    await api(page.request, reservationsApi.addToWaitlist, {
      body: { partySize: 2, name: 'Layla', phone: '0501112222' },
      branchId,
    })
    const loading = lang === 'en' ? 'Loading' : 'جارٍ التحميل'
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      for (const path of ['/host', '/settings/bookings', '/reports/reservations', `/book/${branchId}`]) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.getByText(loading)).toHaveCount(0)
        await expectGoodPage(page)
      }
      await page.goto('/host')
      for (const view of lang === 'en' ? ['Timeline', 'Floor'] : ['الجدول الزمني', 'الصالة']) {
        await page.getByRole('button', { name: view, exact: true }).click()
        await expect(page.getByText(loading)).toHaveCount(0)
        await expectGoodPage(page)
      }
      for (const open of lang === 'en' ? ['New booking', 'Walk-in'] : ['حجز جديد', 'ضيف بدون حجز']) {
        await page.getByRole('button', { name: open, exact: true }).click()
        await expect(page.getByText(loading)).toHaveCount(0)
        await expectGoodPage(page)
        await page.keyboard.press('Escape')
      }
    }
    expect(await page.evaluate(() => document.documentElement.dir)).toBe(lang === 'ar' ? 'rtl' : 'ltr')
  })
}

test('a booking whose answer got lost is not made twice after loading anew', async ({ page, browser }) => {
  const { branchId } = await venue(page)
  await api(page.request, reservationsApi.saveRules, { body: BookingRules.parse({ online: true }), branchId })
  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  const fill = async () => {
    await pickDay(guest, tomorrow())
    await guest.getByRole('button', { name: '20:00', exact: true }).click()
    await guest.getByLabel('Name').fill('Mariam')
    await guest.getByLabel('Phone').fill('0501239999')
    await guest.getByRole('button', { name: 'Book my table' }).click()
  }
  await guest.goto(`/book/${branchId}`)
  // The venue takes the booking, and the phone never hears of it.
  await guest.route('**/api/reservations/public/*', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await route.fetch()
    await route.abort()
  })
  await fill()
  const booked = async () => (await day(page, branchId, tomorrow())).reservations.length
  await expect.poll(booked).toBe(1)
  await guest.unrouteAll({ behavior: 'wait' })
  await guest.reload()
  await fill()
  await expect(guest.getByRole('link', { name: 'Change or cancel' })).toBeVisible()
  expect(await booked()).toBe(1)
  await guest.close()
})

for (const lang of ['en', 'ar'] as const) {
  test(`a venue that wants the mobile shown sends a code before it books (${lang})`, async ({
    page,
    browser,
  }) => {
    const { branchId } = await venue(page)
    await api(page.request, reservationsApi.saveRules, {
      body: BookingRules.parse({ online: true, confirmPhone: 'always' }),
      branchId,
    })
    const words =
      lang === 'en'
        ? { name: 'Name', phone: 'Phone', code: 'Code we sent to your mobile', book: 'Book my table' }
        : { name: 'الاسم', phone: 'الهاتف', code: 'الرمز المرسل إلى هاتفك المتحرك', book: 'احجز طاولتي' }
    const guest = await (
      await browser.newContext({ viewport: { width: 390, height: 844 }, locale: `${lang}-AE` })
    ).newPage()
    await guest.goto(`/book/${branchId}`)
    await pickDay(guest, tomorrow())
    await guest.getByRole('button', { name: '20:00', exact: true }).click()
    await guest.getByLabel(words.name).fill('Mariam')
    await guest.getByLabel(words.phone).fill('0501239999')
    const sent = guest.waitForResponse((r) => r.url().endsWith('/phone-code'))
    await guest.getByRole('button', { name: words.book }).click()
    const { testCode } = (await (await sent).json()) as { testCode: string }
    await expectGoodPage(guest)
    await guest.getByLabel(words.code).fill(testCode)
    await guest.getByRole('button', { name: words.book }).click()
    await expect(guest.getByRole('status')).toBeVisible()
    expect((await day(page, branchId, tomorrow())).reservations).toHaveLength(1)
  })
}

test('another day’s booking is seated only when meant, and can be taken back', async ({ page }) => {
  const { branchId } = await venue(page)
  await api(page.request, reservationsApi.book, {
    body: { date: tomorrow(), time: '20:00', partySize: 2, name: 'Nasser', phone: '0501230020' },
    branchId,
  })
  await page.goto(`/host?date=${tomorrow()}`)
  const row = page.locator('[data-reservation="Nasser"]')
  await row.getByRole('button', { name: 'Arrived' }).click()
  await expect(page.getByRole('dialog')).toContainText('This booking is for another day')
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Seat them now anyway' }).click()
  await expect
    .poll(async () => (await day(page, branchId, tomorrow())).reservations[0]?.status)
    .toBe('arrived')
  await row.getByText('Nasser').click()
  await page.getByRole('button', { name: 'Not seated after all' }).click()
  await expect
    .poll(async () => (await day(page, branchId, tomorrow())).reservations[0]?.status)
    .toBe('booked')
})

test('a free table tapped by mistake is given back from the order screen', async ({ page }) => {
  await venue(page)
  await page.goto('/pos')
  await page.getByRole('button', { name: /^1\b/ }).click()
  await page.getByRole('button', { name: 'Not seated after all' }).click()
  await expect(page).toHaveURL(/\/pos$/)
})
