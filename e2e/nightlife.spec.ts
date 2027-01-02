import {
  catalogApi,
  complianceApi,
  nightlifeApi,
  orderingApi,
  paymentsApi,
  valetApi,
} from '@mubinflow/contracts'
import { api, expect, expectGoodPage, openFromMenu, signUp, test, useArabic } from './support/fixtures.ts'
import { stockNightVenue } from './support/night.ts'

const CLUB = {
  venueTypes: ['nightclub' as const, 'lounge' as const],
  alcoholLicensed: true,
  shishaLicensed: true,
}

test('a night at a club: planned, the door, the bar, a VIP table, shisha and the profit', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const company = await signUp(page, CLUB)
  const { branchId } = company
  const { menu } = await stockNightVenue(company)
  // A bottle package is a set menu: here a bottle on its own.
  await api(page.request, catalogApi.createItem, {
    body: {
      brandId: menu.brandId,
      name: 'Gin service',
      nameAr: 'خدمة الجن',
      type: 'alcohol',
      soldBy: 'portion',
      priceFils: 90_000,
      vatCategory: 'S',
      prepArea: 'bar',
      picture: null,
      allergens: [],
      allergensConfirmed: true,
      diets: [],
      tags: [],
      containsAlcohol: true,
      containsPork: false,
      minAge: 21,
      calories: null,
      prepMinutes: null,
      barcode: null,
      sku: null,
      notInBranches: [],
      groupIds: [],
      comboSteps: [
        {
          id: crypto.randomUUID(),
          name: 'Bottle',
          min: 1,
          max: 1,
          choices: [{ itemId: menu.items.bottle, surchargeFils: 0 }],
        },
      ],
      sectionId: menu.sectionId,
    },
  })

  await page.goto('/')
  await openFromMenu(page, 'Settings', 'Night settings')
  // The two dishes charges are sold as have made themselves.
  for (const label of [
    'Menu item for cover charges and tickets',
    'Menu item for a minimum spend shortfall',
  ]) {
    await expect(page.getByLabel(label).locator('option:checked')).not.toHaveText('Not chosen')
  }
  await page.getByLabel('Seats your shisha permit allows').fill('8')
  await page.getByLabel('Flavours, one on each line').fill('Mint\nDouble apple')
  await page.getByRole('button', { name: 'Gin service' }).click()
  await page.getByLabel('Deposit asked for a pipe').fill('100')
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()

  await openFromMenu(page, 'Guests', 'Nights and events')
  await page.getByRole('button', { name: 'Plan a night' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Friday Night')
  await dialog.getByLabel('Capacity').fill('60')
  await dialog.getByLabel('Cover charge').fill('100')
  await dialog.getByLabel('Of which for drinks').fill('60')
  await dialog.getByLabel('DJ or performer fee').fill('500')
  await dialog.getByRole('button', { name: 'Save night' }).click()
  await page.getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByText('Published').first()).toBeVisible()
  await expectGoodPage(page)

  await page.getByRole('tab', { name: 'VIP tables' }).click()
  await page.getByLabel('T1', { exact: true }).check()
  await page.getByLabel('Minimum spend').fill('1000')
  await page.getByRole('button', { name: 'Save tables' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()

  await page.goto('/pos/door')
  const inside = page.locator('[data-inside]')
  await expect(inside).toHaveText('0')
  await page.getByRole('button', { name: '+' }).click()
  await page.getByLabel('Wristband number').fill('101')
  await page.getByRole('button', { name: 'Let in', exact: true }).first().click()
  await expect(inside).toHaveText('2')
  await page.getByRole('button', { name: 'Add to the list' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Layla')
  await page.getByRole('dialog').getByLabel('Plus-ones').fill('1')
  await page.getByRole('dialog').getByRole('button', { name: 'Add to the list' }).click()
  const layla = page.locator('[data-entry="Layla"]')
  await expect(layla).toContainText('0 of 2 arrived')
  await layla.getByRole('button', { name: 'Let in' }).click()
  await expect(layla).toContainText('1 of 2 arrived')
  await page.getByRole('button', { name: 'Refuse' }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Dress code' }).click()
  await expect(page.getByText('Refused tonight: 1')).toBeVisible()
  await expectGoodPage(page)

  // The cover is paid at the till: one bill for both.
  const board = await api(page.request, nightlifeApi.doorBoard, { branchId })
  const checkId = board.unpaid[0]?.checkId as string
  const pay = async (id: string, amountFils: number) => {
    const paymentId = crypto.randomUUID()
    await api(page.request, paymentsApi.startCard, {
      params: { id },
      body: { paymentId, amountFils, tipFils: 0 },
      branchId,
    })
    await api(page.request, paymentsApi.cardResult, {
      params: { id: paymentId },
      body: { result: 'approved' },
      branchId,
    })
  }
  // Closing the till shows what those already inside have not paid.
  await page.goto('/pos/shift')
  await expect(page.getByRole('alert')).toContainText(/Cover not paid: AED/)
  await expectGoodPage(page)
  await page.goto('/pos/door')
  await pay(checkId, board.unpaid[0]?.amountFils as number)
  await expect(page.getByText('Bills to pay')).toHaveCount(0)

  await page.goto('/pos/bar')
  await page.getByRole('button', { name: 'New tab' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Wristband 101')
  await page.getByRole('dialog').getByRole('button', { name: 'Open tab' }).click()
  await page.getByRole('button', { name: /^Mojito/ }).click()
  // Alcohol: the ID is asked once for the tab, then the drink goes through by itself.
  await page
    .getByRole('dialog', { name: 'Check the ID' })
    .getByRole('button', { name: 'Emirates ID' })
    .click()
  await expect(page.getByRole('region', { name: 'On this tab' })).toContainText('Mojito')
  await page.getByRole('button', { name: 'Same again' }).click()
  await expect(page.getByRole('region', { name: 'On this tab' }).getByRole('listitem')).toHaveCount(2)
  // One tap for a package with nothing to choose; what is left is kept under the guest's name.
  await page.getByRole('button', { name: /^Gin service/ }).click()
  await expect(page.getByRole('region', { name: 'On this tab' }).getByRole('listitem')).toHaveCount(3)
  // The bottle is carried out, and each hand-over is said.
  const onTheWay = page.getByRole('region', { name: 'Bottles on the way' })
  await onTheWay.getByRole('button', { name: 'Take it out' }).click()
  await onTheWay.getByRole('button', { name: 'On the table' }).click()
  await expect(onTheWay).toHaveCount(0)
  await page.getByRole('button', { name: /Keep the rest of Bottle of house/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Keep bottle' }).click()
  await expect(page.getByText('Bottle kept').first()).toBeVisible()
  await page.getByRole('button', { name: 'Use entry credit' }).click()
  await page.getByRole('dialog').getByLabel('Wristband number').fill('101')
  await page.getByRole('dialog').getByRole('button', { name: 'Use entry credit' }).click()
  await expect(page.getByText('of entry credit used').first()).toBeVisible()
  await expectGoodPage(page)

  await page.goto('/pos/vip')
  const t1 = page.locator('[data-vip="T1"]')
  // The tables stand where they are in the room.
  await page.locator('[data-table="T1"]').click()
  await t1.getByRole('button', { name: 'Keep this table' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Khalid')
  await page.getByRole('dialog').getByRole('button', { name: 'Keep this table' }).click()
  await t1.getByRole('button', { name: 'Take a deposit' }).click()
  await page.getByRole('dialog').getByLabel('Deposit', { exact: true }).fill('200')
  await page.getByRole('dialog').getByRole('button', { name: 'Take a deposit' }).click()
  await expect(t1).toContainText(/Deposit held: AED\s200\.00/)
  await t1.getByRole('button', { name: 'They have arrived' }).click()
  await expect(page).toHaveURL(/\/pos\/order\//)
  await expect(page.getByRole('meter')).toBeVisible()
  await expect(page.getByText(/AED\s1,000\.00\sto\sgo/)).toBeVisible()
  // Where the money is taken, what is missing is said, and letting it go asks why.
  const order = await api(page.request, orderingApi.order, {
    params: { id: page.url().split('/pos/order/')[1] ?? '' },
    branchId,
  })
  await page.goto(`/pos/pay/${order.checks[0]?.id}`)
  await expect(page.getByRole('alert')).toContainText(/AED\s1,000\.00 below the minimum/)
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'Let it go' }).click()
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Let the minimum go' })).toBeDisabled()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await page.goto('/pos/vip')
  await expect(page.locator('[data-table="T1"]')).toContainText(/Khalid/)
  await page.locator('[data-table="T1"]').click()
  await expect(t1).toContainText(/AED\s1,000\.00\sto\sgo/)
  await expectGoodPage(page)
  await t1.getByRole('button', { name: 'Charge the shortfall' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Add to the bill' }).click()
  await expect(t1).toContainText('Minimum reached')
  await expect(t1).toContainText('Shortfall charged')

  await page.goto('/pos/shisha')
  await page.getByRole('button', { name: 'Start session' }).click()
  const start = page.getByRole('dialog')
  await start.getByLabel('Table or seat').fill('T2')
  await start.getByLabel('Seats').fill('3')
  await expect(start.getByLabel('Deposit for the pipe')).toHaveValue(/^100/)
  await start.getByLabel('Paid by').selectOption({ label: 'Card' })
  await start.getByLabel(/18 or older/).check()
  await start.getByRole('button', { name: 'Start session' }).click()
  await expect(page.getByText('Seats used: 3 of 8')).toBeVisible()
  const pipe = page.locator('[data-session="T2"]')
  await pipe.getByLabel('Bill').selectOption({ index: 1 })
  await expect(pipe).toContainText(/shisha not added yet/)
  await page.locator('[data-session="T2"]').getByRole('button', { name: 'Coal brought' }).click()
  await expect(page.locator('[data-session="T2"]')).toContainText('Coal rounds: 1')
  await expectGoodPage(page)
  await page.getByRole('button', { name: /^Return AED\s100/ }).click()
  await expect(page.getByText('Seats used: 0 of 8')).toBeVisible()

  await page.goto('/pos/cloakroom')
  await page.getByRole('button', { name: 'Give a ticket' }).click()
  await expect(page.getByRole('status')).toContainText('Ticket 1')
  await page.getByRole('tab', { name: 'Kept bottles' }).click()
  await page.getByLabel('Guest').fill('Khalid')
  await page.getByLabel('Bottle', { exact: true }).fill('House gin')
  await page.getByRole('button', { name: 'Keep bottle' }).click()
  await expect(page.getByText('House gin · Khalid')).toBeVisible()
  await expectGoodPage(page)

  await page.goto('/nights')
  await page.getByRole('button', { name: /Friday Night/ }).click()
  await page.getByRole('tab', { name: 'Profit' }).click()
  await expect(page.getByText('Left after fee, promotion and commissions')).toBeVisible()
  await expect(page.getByText('Guests let in')).toBeVisible()
  await expectGoodPage(page)
  const orders = await api(page.request, orderingApi.board, { branchId })
  expect(orders.orders.length).toBeGreaterThan(0)
})

for (const lang of ['en', 'ar'] as const) {
  test(`night screens are accessible and fit a phone (${lang})`, async ({ page }) => {
    test.setTimeout(90_000)
    if (lang === 'ar') await useArabic(page)
    const company = await signUp(page, CLUB)
    const { branchId } = company
    const { menu, tables } = await stockNightVenue(company)
    await api(page.request, nightlifeApi.saveSettings, {
      body: { entryItemId: menu.items.entry, shortfallItemId: menu.items.shortfall, shishaSeats: 6 },
      branchId,
    })
    const { businessDay } = await api(page.request, nightlifeApi.settings, { branchId })
    const event = await api(page.request, nightlifeApi.createEvent, {
      branchId,
      body: {
        date: businessDay,
        name: 'Friday Night',
        nameAr: 'ليلة الجمعة',
        doorsAt: '21:00',
        capacity: 60,
        entertainment: false,
        special: false,
        ticketed: false,
        coverFils: 0,
        creditFils: 0,
        feeFils: 50_000,
        promoFils: 0,
      },
    })
    const params = { id: event.id }
    await api(page.request, nightlifeApi.publishEvent, { params, branchId })
    await api(page.request, nightlifeApi.saveTablePrices, {
      params,
      branchId,
      body: { prices: [{ tableId: tables.T1 as string, minSpendFils: 100_000, perPerson: false }] },
    })
    const booking = await api(page.request, nightlifeApi.bookTable, {
      branchId,
      body: { eventId: event.id, tableId: tables.T1 as string, name: 'Khalid', covers: 4 },
    })
    await api(page.request, nightlifeApi.seatBooking, { params: { id: booking.id }, branchId })
    await api(page.request, nightlifeApi.addEntry, {
      params,
      branchId,
      body: { kind: 'guest', name: 'Layla', plusOnes: 2 },
    })
    const tab = await api(page.request, nightlifeApi.openTab, { branchId, body: { name: 'Sam' } })
    await api(page.request, orderingApi.idCheck, {
      params: { id: tab.orderId },
      branchId,
      body: { kind: 'alcohol', outcome: 'passed', document: 'passport', reason: null },
    })
    await api(page.request, nightlifeApi.addDrink, {
      params: { id: tab.id },
      body: { menuItemId: menu.items.mojito },
      branchId,
    })
    await api(page.request, nightlifeApi.startShisha, {
      branchId,
      body: { label: 'T2', flavour: 'Mint', seats: 2, ageChecked: true },
    })
    await api(page.request, nightlifeApi.takeCoat, { branchId, body: { items: 2 } })

    const loading = lang === 'en' ? 'Loading' : 'جارٍ التحميل'
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      for (const path of [
        '/pos/door',
        '/pos/bar',
        '/pos/vip',
        '/pos/shisha',
        '/pos/cloakroom',
        '/nights',
        `/nights/${event.id}`,
        '/settings/nightlife',
      ]) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeAttached()
        await expect(page.getByText(loading)).toHaveCount(0)
        if (path === '/pos/bar') {
          await page.getByRole('button', { name: /Sam/ }).click()
          await expect(page.getByText(loading)).toHaveCount(0)
        }
        await expectGoodPage(page)
      }
    }
    expect(await page.evaluate(() => document.documentElement.dir)).toBe(lang === 'ar' ? 'rtl' : 'ltr')
  })
}

test('a second tap after a lost answer lets nobody in twice and pours nothing twice', async ({ page }) => {
  const company = await signUp(page, CLUB)
  const { branchId } = company
  await stockNightVenue(company)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(
    // The night that is on: it began yesterday until the closing hour.
    new Date(Date.now() - 5 * 3_600_000),
  )
  const { id } = await api(page.request, nightlifeApi.createEvent, {
    body: {
      date: today,
      name: 'Tonight',
      doorsAt: '21:00',
      capacity: 50,
      entertainment: false,
      special: false,
      ticketed: false,
      coverFils: 0,
      creditFils: 0,
      feeFils: 0,
      promoFils: 0,
    },
    branchId,
  })
  await api(page.request, nightlifeApi.publishEvent, { params: { id }, branchId })
  /** The server does it; the answer never reaches the screen. */
  const loseAnswer = (url: string) =>
    page.route(
      url,
      async (route) => {
        await route.fetch()
        await route.abort()
      },
      { times: 1 },
    )

  await page.goto('/pos/door')
  const inside = page.locator('[data-inside]')
  await expect(inside).toHaveText('0')
  await loseAnswer('**/api/nightlife/events/*/admit')
  const letIn = page.getByRole('button', { name: 'Let in', exact: true }).first()
  await letIn.click()
  await expect(inside).toHaveText('1')
  await letIn.click()
  await expect(page.getByText(/Inside now: \d/).first()).toBeVisible()
  // What the server holds, not what the screen has caught up with.
  expect((await api(page.request, nightlifeApi.doorBoard, { branchId })).event?.inside).toBe(1)

  await page.goto('/pos/bar')
  await page.getByRole('button', { name: 'New tab' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Samir')
  await loseAnswer('**/api/nightlife/tabs')
  const openTab = page.getByRole('dialog').getByRole('button', { name: 'Open tab' })
  await openTab.click()
  await expect(openTab).toBeEnabled()
  await openTab.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Samir/ })).toHaveCount(1)

  await page.getByRole('button', { name: /^Mojito/ }).click()
  await page
    .getByRole('dialog', { name: 'Check the ID' })
    .getByRole('button', { name: 'Emirates ID' })
    .click()
  const served = page.getByRole('region', { name: 'On this tab' }).getByRole('listitem')
  await expect(served).toHaveCount(1)
  await loseAnswer('**/api/nightlife/tabs/*/drinks')
  const mojito = page.getByRole('button', { name: /^Mojito/ })
  await mojito.click()
  await expect(served).toHaveCount(2)
  await mojito.click()
  await expect(page.getByText('Mojito added').first()).toBeVisible()
  const poured = async () => {
    const [tab] = await api(page.request, nightlifeApi.tabs, { branchId })
    const order = await api(page.request, orderingApi.order, {
      params: { id: tab?.orderId as string },
      branchId,
    })
    return order.lines.length
  }
  expect(await poured()).toBe(2)
  await expect(served).toHaveCount(2)
  // Answered now: the next tap is a new drink.
  await mojito.click()
  await expect(served).toHaveCount(3)
  // Two mojitos are two taps, also when the second comes before the first is answered.
  await mojito.dblclick()
  await expect(served).toHaveCount(5)
})

for (const lang of ['en', 'ar'] as const) {
  test(`a tab moved to a table with a minimum for each guest asks how many they are (${lang})`, async ({
    page,
  }) => {
    const company = await signUp(page, CLUB)
    const { branchId } = company
    const { tables } = await stockNightVenue(company)
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(
      new Date(Date.now() - 5 * 3_600_000),
    )
    const { id } = await api(page.request, nightlifeApi.createEvent, {
      body: {
        date: today,
        name: 'Tonight',
        doorsAt: '21:00',
        capacity: 50,
        entertainment: false,
        special: false,
        ticketed: false,
        coverFils: 0,
        creditFils: 0,
        feeFils: 0,
        promoFils: 0,
      },
      branchId,
    })
    await api(page.request, nightlifeApi.publishEvent, { params: { id }, branchId })
    await api(page.request, nightlifeApi.saveTablePrices, {
      params: { id },
      body: { prices: [{ tableId: tables.T1, minSpendFils: 25_000, perPerson: true }] },
      branchId,
    })
    const tab = await api(page.request, nightlifeApi.openTab, { body: { name: 'Samir' }, branchId })
    if (lang === 'ar') await useArabic(page)
    await page.goto('/pos/bar')
    await page.getByRole('button', { name: /^Samir/ }).click()
    await page.getByRole('button', { name: lang === 'ar' ? 'نقل إلى طاولة' : 'Move to a table' }).click()
    const dialog = page.getByRole('dialog')
    const table = dialog.getByRole('button', { name: 'T1', exact: true })
    await table.click()
    await dialog.getByLabel(lang === 'ar' ? 'عدد الضيوف' : 'Guests').fill('4')
    await expectGoodPage(page)
    await table.click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const minimum = await api(page.request, nightlifeApi.tillMinimum, {
      params: { id: tab.orderId },
      branchId,
    })
    expect(minimum).toMatchObject({ minSpendFils: 100_000 })
  })
}

/** A thumb that presses twice: at once, and a moment later. */
for (const gap of [0, 80, 200]) {
  test(`a button pressed twice ${gap} ms apart does it once`, async ({ page }) => {
    const company = await signUp(page, CLUB)
    const { branchId } = company
    await stockNightVenue(company)
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(
      new Date(Date.now() - 5 * 3_600_000),
    )
    const { id } = await api(page.request, nightlifeApi.createEvent, {
      body: {
        date: today,
        name: 'Tonight',
        doorsAt: '21:00',
        capacity: 50,
        entertainment: false,
        special: false,
        ticketed: false,
        coverFils: 0,
        creditFils: 0,
        feeFils: 0,
        promoFils: 0,
      },
      branchId,
    })
    await api(page.request, nightlifeApi.publishEvent, { params: { id }, branchId })
    const twice = async (button: ReturnType<typeof page.getByRole>) => {
      const box = await button.boundingBox()
      if (!box) throw new Error('no button')
      const at = [box.x + box.width / 2, box.y + box.height / 2] as const
      await page.mouse.click(...at)
      await page.waitForTimeout(gap)
      await page.mouse.click(...at)
      // Both answers are in, and whatever the first one redrew.
      await page.waitForTimeout(1_500)
    }

    await page.goto('/pos/door')
    await expect(page.locator('[data-inside]')).toHaveText('0')
    await page.getByRole('button', { name: '+' }).click()
    await twice(page.getByRole('button', { name: 'Let in', exact: true }).first())
    await page.getByRole('button', { name: 'Add to the list' }).click()
    await page.getByRole('dialog').getByLabel('Name').fill('Layla')
    await page.getByRole('dialog').getByLabel('Plus-ones').fill('3')
    await twice(page.getByRole('dialog').getByRole('button', { name: 'Add to the list' }))
    await expect(page.locator('[data-entry="Layla"]')).toHaveCount(1)
    await twice(page.locator('[data-entry="Layla"]').getByRole('button', { name: 'Let in' }))
    const board = await api(page.request, nightlifeApi.doorBoard, { branchId })
    expect({ inside: board.event?.inside, listed: board.entries.length }).toEqual({ inside: 3, listed: 1 })

    await page.goto('/pos/bar')
    await page.getByRole('button', { name: 'New tab' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Name').fill('Samir')
    await dialog.getByLabel('Amount to hold').fill('300')
    await dialog.getByLabel(/^Approval code/).fill('A100')
    await twice(dialog.getByRole('button', { name: 'Open tab' }))
    const tabs = await api(page.request, nightlifeApi.tabs, { branchId })
    expect(tabs.map((x) => [x.name, x.holdFils])).toEqual([['Samir', 30_000]])

    // The same code of the card machine on a second tab is asked about before it stands.
    await page.getByRole('button', { name: 'New tab' }).click()
    await dialog.getByLabel('Name').fill('Layla')
    await dialog.getByLabel('Amount to hold').fill('200')
    await dialog.getByLabel(/^Approval code/).fill('A100')
    await dialog.getByRole('button', { name: 'Open tab' }).click()
    await expect(dialog.getByRole('alert')).toContainText('already on the open tab of Samir')
    await dialog.getByRole('button', { name: 'Yes, the same code' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await api(page.request, nightlifeApi.tabs, { branchId })).toHaveLength(2)

    // A drink is not a form: two taps are two drinks, however close.
    await page.getByRole('button', { name: /^Samir/ }).click()
    const mojito = page.getByRole('button', { name: /^Mojito/ })
    await mojito.click()
    await page
      .getByRole('dialog', { name: 'Check the ID' })
      .getByRole('button', { name: 'Emirates ID' })
      .click()
    const served = page.getByRole('region', { name: 'On this tab' }).getByRole('listitem')
    await expect(served).toHaveCount(1)
    // The tile itself each time: the list above it grows and moves it.
    await mojito.click()
    await page.waitForTimeout(gap)
    await mojito.click()
    await expect(served).toHaveCount(3)

    await page.goto('/pos/cloakroom')
    await twice(page.getByRole('button', { name: 'Give a ticket' }))
    expect(await api(page.request, nightlifeApi.cloak, { branchId })).toHaveLength(1)

    await page.goto('/pos/valet')
    await page.getByLabel('Plate').fill('DXB A 100')
    await twice(page.getByRole('button', { name: 'Take the car in' }))
    // The code for the guest opens over the page.
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    // Typed again, written differently: the car is already here.
    await page.getByLabel('Plate').fill('dxb a-100')
    await page.getByRole('button', { name: 'Take the car in' }).click()
    await expect(page.getByText('already here').first()).toBeVisible()
    expect(await api(page.request, valetApi.list, { branchId })).toHaveLength(1)
  })
}

for (const lang of ['en', 'ar'] as const) {
  test(`last orders: the floor is shown who is still to be told (${lang})`, async ({ page }) => {
    const company = await signUp(page, CLUB)
    const { branchId } = company
    await stockNightVenue(company)
    // Ten minutes from now on the clock of the venue.
    const clock = (minutes: number) =>
      new Date(Date.now() + (4 * 60 + minutes) * 60_000).toISOString().slice(11, 16)
    const { settings } = await api(page.request, complianceApi.serving, { branchId })
    await api(page.request, complianceApi.saveServing, {
      body: { ...settings, alcoholFrom: clock(-120), alcoholTo: clock(10) },
      branchId,
    })
    await api(page.request, nightlifeApi.openTab, { body: { name: 'Samir' }, branchId })
    if (lang === 'ar') await useArabic(page)
    await page.goto('/pos/bar')
    const panel = page.getByRole('region', { name: lang === 'ar' ? 'الطلب الأخير' : 'Last orders' })
    await expect(panel).toContainText(clock(10).slice(0, 2))
    await expectGoodPage(page)
    await panel.getByRole('button', { name: /Samir/ }).click()
    await expect(panel).toContainText(lang === 'ar' ? 'أُبلغت كل الطاولات' : 'Every table has been told')

    await page.goto('/settings/nightlife')
    await expect(
      page.getByLabel(
        lang === 'ar'
          ? 'كم دقيقة قبل الإغلاق يُعلن الطلب الأخير'
          : 'Minutes before closing to call last orders',
      ),
    ).toHaveValue('30')
  })
}
