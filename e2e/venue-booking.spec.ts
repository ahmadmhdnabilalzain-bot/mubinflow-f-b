import {
  BookingRules,
  floorApi,
  identityApi,
  orderingApi,
  paymentsApi,
  reservationsApi,
} from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { pickDay } from './support/booking.ts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

const dayFrom = (days: number) =>
  new Date(Date.now() + (days * 24 - 1) * 3_600_000).toISOString().slice(0, 10)
const tomorrow = () => dayFrom(1)
/** Set MF_LOOK to a folder to keep pictures of these journeys and look at them. */
const look = async (page: Page, name: string) => {
  if (process.env.MF_LOOK) {
    await page.screenshot({ path: `${process.env.MF_LOOK}/${name}.png`, fullPage: true })
  }
}

async function venue(page: Page) {
  const owner = await signUp(page)
  const { branchId } = owner
  await api(page.request, floorApi.quickSetup, {
    body: {
      areas: [
        { name: 'Hall', nameAr: 'الصالة', count: 4, seats: 4 },
        { name: 'Terrace', nameAr: 'التراس', count: 2, seats: 2, outdoor: true, smoking: true },
      ],
    },
    branchId,
  })
  const plan = await api(page.request, floorApi.getPlan, { branchId })
  const [hall] = plan.areas
  await api(page.request, floorApi.saveRoom, {
    params: { id: hall?.id ?? '' },
    body: {
      version: 0,
      room: {
        width: 900,
        height: 500,
        backdrop: null,
        elements: [
          { id: crypto.randomUUID(), kind: 'window', x: 100, y: 0, width: 600, height: 20, rotation: 0 },
        ],
      },
    },
    branchId,
  })
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  await api(page.request, reservationsApi.saveRules, {
    body: BookingRules.parse({
      online: true,
      spend: [{ id: crypto.randomUUID(), areaIds: [hall?.id], minSpendFils: 40_000, depositFils: 10_000 }],
    }),
    branchId,
  })
  return { ...owner, plan }
}

const day = (page: Page, branchId: string) =>
  api(page.request, reservationsApi.day, { query: { date: tomorrow() }, branchId })

test('a guest picks a table on the venue plan, pays the deposit and moves to another table', async ({
  page,
  browser,
}) => {
  const { branchId } = await venue(page)
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })
  const guest = await phone.newPage()
  await guest.goto(`/book/${branchId}`)
  await pickDay(guest, tomorrow())
  await guest.getByRole('button', { name: '20:00', exact: true }).click()

  await expect(guest.getByRole('group', { name: 'Tables in Hall' })).toBeVisible()
  await expect(guest.locator('[data-element="window"]')).toBeVisible()
  await expectGoodPage(guest)
  await guest.locator('[data-table="2"]').tap()
  const chosen = guest.getByRole('region', { name: 'Table 2' })
  await expect(chosen).toContainText(/Minimum spend AED\s400\.00/)
  await expect(chosen).toContainText(/Pay AED\s100\.00 now/)
  await chosen.getByRole('button', { name: 'Take table 2' }).click()
  await expect(guest.getByTestId('held')).toContainText(/held for you for (9:\d\d|10:00)/)
  await look(guest, 'en-phone-choose-table')

  // Somebody else looking at the same moment sees it taken, and nothing about who.
  const other = await (await browser.newContext()).newPage()
  await other.goto(`/book/${branchId}`)
  await pickDay(other, tomorrow())
  await other.getByRole('button', { name: '20:00', exact: true }).click()
  await other.getByRole('button', { name: 'List' }).click()
  await expect(other.locator('[data-choice="2"]')).toContainText('Taken')
  await expect(other.locator('[data-choice="1"]')).toContainText('Free')
  // Filters narrow the list.
  await other.getByRole('button', { name: 'Smoking', exact: true }).click()
  await expect(other.locator('[data-choice]')).toHaveCount(2)
  await other.close()

  await guest.getByLabel('Name').fill('Mariam')
  await guest.getByLabel('Phone').fill('0501239999')
  await guest.getByRole('button', { name: 'Book table 2' }).click()
  await expect(guest.getByText('Your table is booked')).toBeVisible()
  await guest.getByRole('button', { name: /^Pay deposit AED\s100\.00$/ }).click()
  await guest.getByRole('button', { name: /^Pay/ }).click()
  await expect(guest.getByTestId('deposit')).toContainText(/Deposit paid: AED\s100\.00/)
  await expect(guest.getByTestId('my-table')).toContainText('2')

  const download = guest.waitForEvent('download')
  await guest.getByRole('button', { name: 'Add to my calendar' }).click()
  expect((await download).suggestedFilename()).toBe('booking.ics')

  await guest.getByRole('button', { name: 'Change time or guests' }).click()
  await guest.getByRole('button', { name: 'List' }).click()
  await guest.locator('[data-choice="3"]').click()
  await guest.getByRole('button', { name: 'Take table 3' }).click()
  await guest.getByRole('button', { name: 'Save new time' }).click()
  await expect(guest.getByTestId('my-table')).toContainText('3')
  await look(guest, 'en-phone-my-booking')
  await expectGoodPage(guest)
  await phone.close()

  const [booking] = (await day(page, branchId)).reservations
  expect(booking).toMatchObject({ name: 'Mariam', chosenByGuest: true, minSpendFils: 40_000 })
})

test('the booking page in Arabic keeps the room as it is and works by keyboard', async ({ page }) => {
  await useArabic(page)
  const { branchId } = await venue(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/book/${branchId}`)
  const first = page.locator(`button[data-date="${tomorrow()}"]`)
  await page.locator('button[data-date]').first().waitFor()
  if ((await first.count()) === 0) await page.getByRole('button', { name: 'الشهر التالي' }).click()
  await first.click()
  await page.getByRole('button', { name: '20:00', exact: true }).click()
  const plan = page.getByRole('group', { name: 'طاولات الصالة' })
  await expect(plan).toBeVisible()
  expect(await plan.getAttribute('dir')).toBe('ltr')
  // Table 1 stands at the left of the room in Arabic as in English.
  const [one, two] = await Promise.all(
    ['1', '2'].map((n) => page.locator(`[data-table="${n}"]`).boundingBox()),
  )
  expect(one?.x ?? 0).toBeLessThan(two?.x ?? 0)
  await page.locator('[data-table="1"]').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('region', { name: 'الطاولة 1' })).toBeVisible()
  await look(page, 'ar-phone-choose-table')
  await expectGoodPage(page)
})

test('an owner sets a price rule, staff move the guest with a message and charge the minimum', async ({
  page,
}) => {
  const { branchId } = await venue(page)
  await page.goto('/settings/bookings')
  await page.getByRole('button', { name: 'Add a price rule' }).click()
  const rule = page.getByRole('region', { name: 'Rule 2' })
  await rule.getByLabel('Minimum spend (AED)').fill('150')
  await rule.getByRole('button', { name: 'Terrace' }).click()
  await page.getByLabel('Minutes a table is held').fill('7')
  await page.getByRole('button', { name: 'Save booking rules' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
  const saved = await api(page.request, reservationsApi.getRules, { branchId })
  expect(saved.rules).toMatchObject({ holdMinutes: 7, spend: [{}, { minSpendFils: 15_000 }] })
  await expectGoodPage(page)

  const plan = await api(page.request, floorApi.getPlan, { branchId })
  await api(page.request, reservationsApi.book, {
    body: {
      date: dayFrom(0),
      time: '20:00',
      partySize: 2,
      name: 'Sami',
      phone: '0505550000',
      tableIds: [plan.tables[0]?.id ?? ''],
    },
    branchId,
  })
  await page.goto('/host')
  await page.locator('[data-reservation="Sami"]').getByText('Sami').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(/Minimum spend\s*AED\s400\.00/)
  await dialog.getByRole('button', { name: '2', exact: true }).click()
  await dialog.getByRole('button', { name: '1', exact: true }).click()
  await dialog.getByLabel('Say to the guest (optional)').fill('You now sit by the window')
  await dialog.getByRole('button', { name: 'Move to the chosen table' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
  await dialog.getByRole('button', { name: 'Seat', exact: true }).click()

  const booked = async () => (await api(page.request, reservationsApi.day, { branchId })).reservations[0]
  await expect.poll(async () => (await booked())?.status).toBe('seated')
  await expect
    .poll(async () => (await api(page.request, orderingApi.board, { branchId })).orders.length)
    .toBe(1)
  const [order] = (await api(page.request, orderingApi.board, { branchId })).orders
  await page.goto(`/pos/order/${order?.id}`)
  await expect(page.getByText(/AED\s400\.00/).first()).toBeVisible()
  await page.getByRole('button', { name: 'Charge what is missing' }).click()
  await expect(page.getByRole('button', { name: 'Charge what is missing' })).toHaveCount(0)
})

test('a guest corrects an allergy and is told what a cancellation gives back', async ({ page, browser }) => {
  const { branchId, plan } = await venue(page)
  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await guest.goto(`/book/${branchId}`)
  await pickDay(guest, tomorrow())
  await guest.getByRole('button', { name: '20:00', exact: true }).click()
  await guest.getByRole('button', { name: 'List' }).click()
  await guest.locator(`[data-choice="${plan.tables[0]?.name}"]`).click()
  await guest.getByRole('button', { name: `Take table ${plan.tables[0]?.name}` }).click()
  await guest.getByLabel('Name').fill('Layla')
  await guest.getByLabel('Phone').fill('0501230001')
  await guest.getByRole('button', { name: /^Book table/ }).click()
  await guest.getByRole('button', { name: /^Pay deposit/ }).click()
  await guest.getByRole('button', { name: /^Pay/ }).click()
  await expect(guest.getByTestId('deposit')).toContainText(/Deposit paid/)

  const allergies = guest.getByTestId('allergies')
  await allergies.getByRole('button', { name: 'Peanuts' }).click()
  // Nothing about a person's health is kept before they agree to it.
  await expect(allergies.getByRole('button', { name: 'Save allergies' })).toBeDisabled()
  await allergies.getByRole('checkbox').check()
  await allergies.getByRole('button', { name: 'Save allergies' }).click()
  await expect(guest.getByText('The venue has your change').first()).toBeVisible()
  expect((await day(page, branchId)).reservations[0]?.allergies).toEqual(['peanuts'])
  await expectGoodPage(guest)

  await guest.getByRole('button', { name: 'Cancel booking' }).click()
  await expect(guest.getByRole('dialog')).toContainText(/AED\s100\.00 you paid comes back/)
})

test('booking needs only a name and a mobile, each table says its facts, and WhatsApp is a button', async ({
  page,
}) => {
  const { branchId } = await venue(page)
  const { rules } = await api(page.request, reservationsApi.getRules, { branchId })
  await api(page.request, reservationsApi.saveRules, {
    body: { ...rules, whatsapp: '050 111 2222' },
    branchId,
  })
  await page.goto(`/book/${branchId}`)
  await pickDay(page, tomorrow())
  await page.getByRole('button', { name: '20:00', exact: true }).click()
  await expect(page.locator('[data-table="1"]')).toContainText('4 seats')
  await expect(page.locator('[data-table="1"]')).toContainText('min 400')
  await page.getByRole('button', { name: 'List' }).click()
  const row = page.locator('[data-choice="1"]')
  for (const fact of ['4 seats', 'Free', 'Inside', 'Non-smoking', 'Minimum spend']) {
    await expect(row).toContainText(fact)
  }
  await expect(page.locator('input[type="email"]')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Ask us on WhatsApp' })).toHaveAttribute(
    'href',
    'https://wa.me/971501112222',
  )
  await page.getByLabel('Name').fill('Noor')
  await page.getByLabel('Phone').fill('0501230002')
  await page.getByRole('button', { name: 'Book my table' }).click()
  await expect(page.getByText('Your table is booked')).toBeVisible()
  // This browser knows the guest now.
  await page.goto(`/book/${branchId}`)
  await expect(page.getByLabel('Name')).toHaveValue('Noor')
  await expect(page.getByLabel('Phone')).toHaveValue('0501230002')
})

test('a booked guest orders ahead, pays, and the kitchen holds it for the time', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  const { branchId } = company
  await stockVenue(company)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  await api(page.request, reservationsApi.saveRules, {
    body: BookingRules.parse({ online: true, orderAhead: true }),
    branchId,
  })
  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await guest.goto(`/book/${branchId}`)
  await pickDay(guest, tomorrow())
  await guest.getByRole('button', { name: '20:00', exact: true }).click()
  await guest.getByLabel('Name').fill('Hana')
  await guest.getByLabel('Phone').fill('0501230003')
  await guest.getByRole('button', { name: 'Book my table' }).click()
  await guest.getByRole('link', { name: 'Change or cancel' }).click()

  await guest.getByRole('button', { name: 'Order food and drinks' }).click()
  await guest.getByRole('button', { name: 'One more Margherita' }).click()
  await guest.getByRole('button', { name: 'Regular' }).click()
  await expect(guest.getByTestId('refund-rule')).toContainText('not refunded')
  const pay = guest.getByRole('button', { name: /^Pay AED/ })
  await expect(pay).toBeDisabled()
  await guest.getByText('I have read this and agree').click()
  await expectGoodPage(guest)
  await look(guest, 'en-phone-order-ahead')
  await pay.click()
  // The practice payment page of the built-in gateway.
  await guest.getByRole('button', { name: /^Pay/ }).click()
  await expect(guest.getByTestId('ahead-paid')).toContainText(/Paid AED/)
  await expect(guest.getByTestId('ahead-paid')).toContainText('Margherita')
  await guest.getByRole('button', { name: 'I am late by 15 minutes' }).click()
  await expect(guest.getByText('The kitchen has your new time').first()).toBeVisible()
  await guest.close()

  // Tomorrow's food is not on the kitchen's screen yet. The host sees what was paid.
  const { tickets } = await api(page.request, orderingApi.kitchen, { query: {}, branchId })
  expect(tickets).toEqual([])
  await page.goto(`/host?date=${tomorrow()}`)
  await page.locator('[data-reservation="Hana"]').getByText('Hana').click()
  await expect(page.getByRole('dialog')).toContainText(/Paid ahead\s*AED/)
})

test('the host sends back what cannot be served, and the guest is told', async ({ page, browser }) => {
  const company = await signUp(page)
  const { branchId } = company
  await stockVenue(company)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  await api(page.request, reservationsApi.saveRules, {
    body: BookingRules.parse({ online: true, orderAhead: true }),
    branchId,
  })
  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await guest.goto(`/book/${branchId}`)
  await pickDay(guest, tomorrow())
  await guest.getByRole('button', { name: '20:00', exact: true }).click()
  await guest.getByLabel('Name').fill('Rami')
  await guest.getByLabel('Phone').fill('0501230004')
  await guest.getByRole('button', { name: 'Book my table' }).click()
  await guest.getByRole('link', { name: 'Change or cancel' }).click()
  await guest.getByRole('button', { name: 'Order food and drinks' }).click()
  await guest.getByRole('button', { name: 'One more Margherita' }).click()
  await guest.getByRole('button', { name: 'Regular' }).click()
  await guest.getByText('I have read this and agree').click()
  await guest.getByRole('button', { name: /^Pay AED/ }).click()
  await guest.getByRole('button', { name: /^Pay/ }).click()
  await expect(guest.getByTestId('ahead-paid')).toContainText('Margherita')

  await page.goto(`/host?date=${tomorrow()}`)
  await page.locator('[data-reservation="Rami"]').getByText('Rami').click()
  const dialog = page.getByRole('dialog')
  const food = dialog.getByRole('region', { name: 'Order ahead' })
  await food.getByText('1 × Margherita').click()
  await food.getByLabel('Say to the guest (optional)').fill('No more dough tonight')
  await food.getByRole('button', { name: 'We cannot serve these: send the money back' }).click()
  await expect(page.getByText('The money is on its way back').first()).toBeVisible()
  await expect(food.getByText('1 × Margherita')).toHaveCount(0)

  await guest.reload()
  await expect(guest.getByText('No more dough tonight')).toBeVisible()
  // What the payment company has done, not a promise.
  await expect(guest.getByTestId('refund')).toContainText('was sent back on', { timeout: 30_000 })
  await expectGoodPage(guest)
  await guest.evaluate(() => localStorage.setItem('mf.lang', 'ar'))
  await guest.reload()
  await expect(guest.getByTestId('refund')).toContainText('أُعيد مبلغ')
  await guest.close()
})

test('a guest adds a cake while booking and pays for it on the next screen', async ({ page, browser }) => {
  const company = await signUp(page)
  const { branchId } = company
  await stockVenue(company)
  await api(page.request, identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await api(page.request, paymentsApi.saveGateway, { body: { provider: 'test' } })
  await api(page.request, reservationsApi.saveRules, {
    body: BookingRules.parse({ online: true, orderAhead: true }),
    branchId,
  })
  // The owner picks what is offered with a booking.
  await page.goto('/settings/bookings')
  await page.getByTestId('booking-extras').getByRole('button', { name: 'Margherita' }).click()
  await page.getByRole('button', { name: 'Save booking rules' }).click()
  await expect(page.getByText(/saved/i).first()).toBeVisible()

  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await guest.goto(`/book/${branchId}`)
  await pickDay(guest, tomorrow())
  await guest.getByRole('button', { name: '20:00', exact: true }).click()
  await guest.getByLabel('Name').fill('Sami')
  await guest.getByLabel('Phone').fill('0501230006')
  await guest.getByRole('button', { name: 'One more Margherita' }).click()
  await expectGoodPage(guest)
  await look(guest, 'en-phone-booking-extras')
  await guest.getByRole('button', { name: 'Book my table' }).click()
  await guest.getByRole('link', { name: 'Pay for what you chose' }).click()
  // Already chosen: only the size, the reading of the rule and the payment are left.
  await guest.getByRole('button', { name: 'Regular' }).click()
  await guest.getByText('I have read this and agree').click()
  await guest.getByRole('button', { name: /^Pay AED/ }).click()
  await guest.getByRole('button', { name: /^Pay/ }).click()
  await expect(guest.getByTestId('ahead-paid')).toContainText('Margherita')
  await guest.close()
})

test('before booking, a guest sees sun, noise and how far the stage is', async ({ page }) => {
  const { branchId, plan } = await venue(page)
  const terrace = plan.areas[1]
  // The owner says it on the floor page.
  await page.goto('/floor')
  await page
    .getByRole('button', { name: /Terrace/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Change area' }).click()
  await page.getByLabel('From').fill('11:00')
  await page.getByLabel('Until').fill('23:00')
  await page.getByLabel('How loud it is').selectOption('lively')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await api(page.request, floorApi.saveRoom, {
    params: { id: terrace?.id ?? '' },
    body: {
      version: 0,
      room: {
        width: 900,
        height: 500,
        backdrop: null,
        elements: [
          { id: crypto.randomUUID(), kind: 'stage', x: 600, y: 300, width: 200, height: 100, rotation: 0 },
        ],
      },
    },
    branchId,
  })
  await page.goto(`/book/${branchId}`)
  await pickDay(page, tomorrow())
  await page.getByRole('button', { name: '20:00', exact: true }).click()
  await page.getByRole('button', { name: 'Terrace' }).click()
  await expect(page.getByTestId('area-facts')).toContainText(/In the sun at .*Lively area/)
  await page.locator('[data-table="5"]').click()
  await expect(page.getByTestId('table-facts')).toContainText(/metres from the stage/)
  await expectGoodPage(page)
  await look(page, 'en-table-facts')
})

test('a guest who takes a plain table is offered the one with a view', async ({ page }) => {
  const { branchId, plan } = await venue(page)
  const [hall] = plan.areas
  const first = plan.tables.find((x) => x.name === '1')
  const second = plan.tables.find((x) => x.name === '2')
  await api(page.request, floorApi.saveTable, {
    params: { id: second?.id ?? '' },
    body: { ...(second as NonNullable<typeof second>), features: ['view'] },
    branchId,
  })
  const { rules } = await api(page.request, reservationsApi.getRules, { branchId })
  await api(page.request, reservationsApi.saveRules, {
    body: {
      ...rules,
      offerBetter: true,
      spend: [
        {
          ...rules.spend[0],
          id: crypto.randomUUID(),
          tableIds: [second?.id],
          areaIds: [],
          minSpendFils: 90_000,
        },
        { ...rules.spend[0], areaIds: [hall?.id], tableIds: [] },
      ],
    } as never,
    branchId,
  })
  await page.goto(`/book/${branchId}`)
  await pickDay(page, tomorrow())
  await page.getByRole('button', { name: '20:00', exact: true }).click()
  await page.locator(`[data-table="${first?.name}"]`).click()
  await page.getByRole('button', { name: 'Take table 1' }).click()
  await expect(page.getByTestId('better-table')).toContainText(/Table 2 has a view.*900/)
  await page.getByRole('button', { name: 'See table 2' }).click()
  await page.getByRole('button', { name: 'Take table 2' }).click()
  await expect(page.getByTestId('better-table')).toHaveCount(0)
})

test('a guest asks to be told when a full time frees up', async ({ page }) => {
  const { branchId } = await signUp(page)
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 1, seats: 4 }] },
    branchId,
  })
  await api(page.request, reservationsApi.saveRules, {
    body: BookingRules.parse({ online: true, tellWhenFree: true }),
    branchId,
  })
  await api(page.request, reservationsApi.book, {
    body: { date: tomorrow(), time: '20:00', partySize: 2, name: 'First', phone: '0501230008' },
    branchId,
  })
  await page.goto(`/book/${branchId}`)
  await pickDay(page, tomorrow())
  const box = page.getByTestId('tell-me')
  await box.getByRole('button', { name: '20:00' }).click()
  await box.getByLabel('Name').fill('Sara')
  await box.getByLabel('Phone').fill('0501230009')
  await expectGoodPage(page)
  await look(page, 'en-tell-me')
  await box.getByRole('button', { name: 'Tell me' }).click()
  await expect(page.getByText('We will send you a message')).toBeVisible()
  // The link in that message opens on the day, time and party that were asked for.
  await page.goto(`/book/${branchId}?date=${tomorrow()}&time=18%3A00&party=3`)
  await expect(page.getByRole('button', { name: '18:00', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByRole('button', { name: '3', exact: true }).first()).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('a guest books a birthday and the host ticks off what is got ready', async ({ page, browser }) => {
  const { branchId } = await signUp(page)
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] },
    branchId,
  })
  await api(page.request, reservationsApi.saveRules, { body: BookingRules.parse({ online: true }), branchId })
  await page.goto('/settings/bookings')
  await page.getByTestId('occasion-rules').getByLabel('Birthday').fill('Order flowers\nTell the DJ')
  await page.getByRole('button', { name: 'Save booking rules' }).click()
  await expect(page.getByText(/saved/i).first()).toBeVisible()
  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await guest.goto(`/book/${branchId}`)
  await pickDay(guest, tomorrow())
  await guest.getByRole('button', { name: '20:00', exact: true }).click()
  await guest.getByLabel('Name').fill('Mona')
  await guest.getByLabel('Phone').fill('0501230010')
  await guest.getByLabel('Is it an occasion?').selectOption('birthday')
  await expectGoodPage(guest)
  await guest.getByRole('button', { name: 'Book my table' }).click()
  await expect(guest.getByText('Your table is booked')).toBeVisible()
  await guest.close()
  await page.goto(`/host?date=${tomorrow()}`)
  await page.locator('[data-reservation="Mona"]').getByText('Mona').click()
  const tasks = page.getByTestId('occasion-tasks')
  await tasks.getByText('Order flowers').click()
  await expect(tasks.getByRole('checkbox', { name: 'Order flowers' })).toBeChecked()
  await expectGoodPage(page)
  await look(page, 'en-occasion-tasks')
})

test('a guest at the door joins the queue from their phone and sees the table is ready', async ({
  page,
  browser,
}) => {
  const { branchId } = await venue(page)
  const { rules } = await api(page.request, reservationsApi.getRules, { branchId })
  // Open all day, so that the queue is open whenever this runs.
  await api(page.request, reservationsApi.saveRules, {
    body: {
      ...rules,
      waitlistOnline: true,
      periods: [{ name: 'All day', nameAr: '', days: [], from: '05:00', to: '04:30', stayMinutes: null }],
    },
    branchId,
  })
  await page.goto('/settings/bookings')
  await expect(page.getByTestId('queue-code')).toContainText(`/book/${branchId}/wait`)
  await page.getByRole('link', { name: 'Print the door sign' }).click()
  await expect(page.getByTestId('queue-sheet')).toContainText('Scan to join the queue')
  await expect(page.getByTestId('queue-sheet')).toContainText('امسح الرمز')
  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await guest.goto(`/book/${branchId}/wait`)
  await guest.getByLabel('Name').fill('Dana')
  await guest.getByLabel('Phone').fill('0501230005')
  await expectGoodPage(guest)
  await guest.getByRole('button', { name: 'Put me on the list' }).click()
  await expect(guest.getByTestId('queue')).toContainText('You are next')
  const [waiting] = (await api(page.request, reservationsApi.day, { branchId })).reservations
  await api(page.request, reservationsApi.setStatus, {
    params: { id: waiting?.id ?? '' },
    body: { action: 'ready' },
    branchId,
  })
  await expect(guest.getByTestId('queue')).toContainText('Your table is ready', { timeout: 20_000 })
  await expectGoodPage(guest)
  await guest.close()
})

test('a cancel window left open past the last free moment asks again with the new figure', async ({
  page,
}) => {
  const company = await signUp(page)
  const { branchId } = company
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 1, seats: 4 }] },
    branchId,
  })
  await api(page.request, reservationsApi.saveRules, {
    body: BookingRules.parse({ online: true }),
    branchId,
  })
  await page.goto(`/book/${branchId}`)
  await pickDay(page, tomorrow())
  await page.getByRole('button', { name: '20:00', exact: true }).click()
  await page.getByLabel('Name').fill('Salem')
  await page.getByLabel('Phone').fill('0501230013')
  await page.getByRole('button', { name: 'Book my table' }).click()
  // The only table: the time is gone from the list, and the guest must still be told that it is theirs.
  await expect(page.getByText('Your table is booked')).toBeVisible()
  await page.getByRole('link', { name: 'Change or cancel' }).click()
  await page.getByRole('button', { name: 'Cancel booking' }).click()
  // The server's answer to an old promise, whatever made it old.
  await page.route('**/reservations/manage/*/cancel', (route) =>
    route.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'cancel_changed', message: 'changed' } }),
    }),
  )
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).click()
  await expect(page.getByRole('dialog')).toContainText('has changed since you opened this')
  await expectGoodPage(page)
})

// A venue with its own server cannot be cut off here (two-servers.test does that), so the server's answer is shaped.
test('a guest whose booking is a request is told by when, and what to do if it cannot be had', async ({
  page,
}) => {
  const { branchId } = await signUp(page)
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] },
    branchId,
  })
  await api(page.request, reservationsApi.saveRules, { body: BookingRules.parse({ online: true }), branchId })
  await page.goto('/settings/bookings')
  await expect(page.getByLabel('Online bookings while the venue')).toBeVisible()
  await page.goto(`/book/${branchId}`)
  await pickDay(page, tomorrow())
  await page.getByRole('button', { name: '20:00', exact: true }).click()
  await page.getByLabel('Name').fill('Reem')
  await page.getByLabel('Phone').fill('0501230014')
  await page.getByRole('button', { name: 'Book my table' }).click()
  await expect(page.getByText('Your table is booked')).toBeVisible()
  let shaped: Record<string, unknown> = { confirmBy: new Date(Date.now() + 15 * 60_000).toISOString() }
  await page.route('**/reservations/manage/*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), ...shaped } })
  })
  await page.getByRole('link', { name: 'Change or cancel' }).click()
  await expect(page.getByTestId('request')).toContainText('We will confirm by')
  await expectGoodPage(page)
  shaped = { status: 'cancelled', declined: true }
  await page.reload()
  await expect(page.getByTestId('declined')).toContainText('could not confirm')
  await expect(page.getByRole('link', { name: 'See other free times' })).toHaveAttribute('href', /party=2/)
  await expectGoodPage(page)
  await page.evaluate(() => localStorage.setItem('mf.lang', 'ar'))
  await page.reload()
  await expect(page.getByTestId('declined')).toContainText('تعذّر')
  await expectGoodPage(page)
})
