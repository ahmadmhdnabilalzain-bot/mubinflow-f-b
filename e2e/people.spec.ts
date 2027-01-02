import { complianceApi, floorApi, identityApi, peopleApi, reservationsApi } from '@mubinflow/contracts'
import type { Browser, Page } from '@playwright/test'
import { createCable } from '../apps/api/test/cable.ts'
import { api, expect, expectGoodPage, type SignedUp, signUp, test, useArabic } from './support/fixtures.ts'

const day = (offset = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(
    new Date(Date.now() + offset * 86_400_000),
  )
const month = () => day().slice(0, 7)

/** A waiter with a PIN and their own sign-in, with a staff file and pay. */
async function waiter(page: Page, company: SignedUp, name = 'Sara', nameAr = 'سارة', pin = '2468') {
  const email = `${name.toLowerCase()}-${crypto.randomUUID().slice(-12)}@example.com`
  const user = await api(page.request, identityApi.createUser, {
    body: {
      name,
      email,
      password: 'correct horse battery',
      pin,
      roles: [{ branchId: null, builtinRole: 'waiter', roleId: null }],
    },
  })
  const staffId = crypto.randomUUID()
  await api(page.request, peopleApi.saveStaff, {
    params: { id: staffId },
    body: {
      name,
      nameAr,
      job: 'waiter',
      userId: user.id,
      homeBranchId: company.branchId,
      branchIds: [company.branchId],
      startDate: '2025-01-05',
    },
  })
  await api(page.request, peopleApi.addPay, {
    params: { id: staffId },
    body: { fromDate: '2025-01-05', basicFils: 300_000, housingFils: 100_000 },
  })
  return { staffId, email }
}

async function signIn(page: Page, email: string) {
  await api(page.request, identityApi.login, { body: { email, password: 'correct horse battery' } })
}

test('a manager adds a staff member, their document and pay, and pay stays hidden until asked for', async ({
  page,
}) => {
  await signUp(page)
  await page.goto('/team/staff')
  await page.getByRole('button', { name: 'Add staff member' }).first().click()
  const panel = page.getByRole('dialog')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(panel.getByText('This is needed.').first()).toBeVisible()
  await panel.getByLabel('Name', { exact: true }).fill('Ravi')
  await panel.getByLabel('Job', { exact: true }).selectOption('cook')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(panel.getByRole('tab', { name: 'Documents' })).toBeVisible()

  await panel.getByRole('tab', { name: 'Documents' }).click()
  await panel.getByRole('button', { name: 'Add document' }).click()
  await panel.getByLabel('Document', { exact: true }).selectOption('health_card')
  await panel.getByLabel('Number', { exact: true }).fill('HC-991')
  await panel.getByLabel('Expires on').fill(day(20))
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(panel.getByText('Health card')).toBeVisible()

  await panel.getByRole('tab', { name: 'Pay and bank' }).click()
  await expect(panel.getByLabel('Basic salary')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Show pay and numbers' }).click()
  await panel.getByLabel('Basic salary').fill('2400')
  await panel.getByRole('button', { name: 'Save new pay' }).click()
  await expect(panel.getByRole('cell', { name: '2,400.00' }).first()).toBeVisible()
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('row', { name: /Ravi.*Cook.*Health card/ })).toBeVisible()
  await expect(page.getByText('Documents expiring')).toBeVisible()
})

test('a shift is planned and published, clocked at the shared screen and seen on the waiter’s phone', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)

  await page.goto('/team/rota')
  await page
    .getByRole('button', { name: /^Add shift for Sara/ })
    .first()
    .click()
  // Monday may already be past: plan today so the clock screen shows it.
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  const weekday = (new Date(`${day()}T12:00:00Z`).getUTCDay() + 6) % 7
  await page
    .getByRole('button', { name: /^Add shift for Sara/ })
    .nth(weekday)
    .click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('From', { exact: true }).fill('10:00')
  await dialog.getByLabel('To', { exact: true }).fill('22:00')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Over the normal day by 3h 0m')).toBeVisible()
  await expect(page.getByText('1 shift not published')).toBeVisible()
  await page.getByRole('button', { name: 'Publish to staff' }).click()
  await expect(page.getByText('Published. Staff were told.', { exact: true })).toBeVisible()

  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Staff door', kind: 'till' },
    branchId: company.branchId,
  })
  const door = await (await browser.newContext()).newPage()
  await door.goto('/device')
  await door.getByLabel('Pairing code').fill(pairingCode)
  await door.getByRole('button', { name: 'Connect' }).click()
  await expect(door.getByRole('button', { name: 'Sara' })).toBeVisible()
  await door.goto('/clock')
  await door.getByRole('button', { name: 'Sara' }).click()
  await door.keyboard.type('2468')
  await door.keyboard.press('Enter')
  await door.getByRole('button', { name: 'Clock in' }).click()
  await expect(door.getByRole('status').filter({ hasText: 'Sara: Clock in' })).toBeVisible()

  await page.goto('/team/attendance')
  await expect(page.getByRole('row', { name: /Sara.*(Working now|Late)/ })).toBeVisible()

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await signIn(phone, sara.email)
  await phone.goto('/my')
  await expect(phone.getByText(/^Clocked in since/)).toBeVisible()
  await phone.getByRole('tab', { name: 'Shifts' }).click()
  await expect(phone.getByText('10:00–22:00')).toBeVisible()
})

test('a waiter asks for leave on the phone and the manager approves it', async ({ page, browser }) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await signIn(phone, sara.email)
  await phone.goto('/my')
  await phone.getByRole('tab', { name: 'Leave' }).click()
  await phone.getByRole('button', { name: 'Ask for leave' }).click()
  const dialog = phone.getByRole('dialog')
  await dialog.getByLabel('From', { exact: true }).fill(day(30))
  await dialog.getByLabel('To', { exact: true }).fill(day(32))
  await dialog.getByRole('button', { name: 'Send request' }).click()
  await expect(phone.getByText('Waiting', { exact: true })).toBeVisible()

  await page.goto('/team/leave')
  await page.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByRole('row', { name: /Sara.*Approved/ })).toBeVisible()
  await phone.reload()
  await phone.getByRole('tab', { name: 'Leave' }).click()
  await expect(phone.getByText('Approved', { exact: true })).toBeVisible()
})

test('payroll is prepared, approved, the wage file made and the payslip read', async ({ page, browser }) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)
  await page.goto('/team/payroll')
  await page.getByRole('button', { name: 'Prepare' }).click()
  await expect(page.getByRole('heading', { name: /^Payroll · / })).toBeVisible()
  await expect(page.getByRole('row', { name: /Sara.*4,000\.00/ })).toBeVisible()
  await page.getByRole('button', { name: 'Approve and lock' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and lock' }).click()
  await page.getByRole('button', { name: 'Make wage file' }).click()
  await expect(page.getByText('Enter the establishment number in Rules.')).toBeVisible()

  await api(page.request, peopleApi.savePayrollSettings, {
    body: { employerId: '0000001234567', employerRoutingCode: '402620108' },
  })
  await api(page.request, peopleApi.saveBank, {
    params: { id: sara.staffId },
    body: { labourPersonId: '123456', routingCode: '302620122', iban: 'AE070331234567890123456' },
  })
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Make wage file' }).click()
  expect((await download).suggestedFilename()).toMatch(/\.SIF$/)
  await page.getByRole('button', { name: 'Mark as paid' }).click()
  await expect(page.getByText(/^Paid on /)).toBeVisible()

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await signIn(phone, sara.email)
  await phone.goto('/my')
  await phone.getByRole('tab', { name: 'Pay' }).click()
  await phone.getByRole('link', { name: /4,000\.00/ }).click()
  await expect(phone.getByRole('heading', { name: /^Payslip / })).toBeVisible()
  await expect(phone.getByText('Housing allowance')).toBeVisible()
  await phone.goto('/team/payroll')
  await expect(phone.getByText('You are not allowed to do this.')).toBeVisible()
})

test('a manager writes an opening checklist and it is ticked off', async ({ page }) => {
  await signUp(page)
  await page.goto('/team/tasks')
  await page.getByRole('button', { name: 'Add checklist' }).first().click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Name', { exact: true }).fill('Opening')
  await panel.getByLabel('Task', { exact: true }).fill('Lights on')
  await panel.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Done: Lights on' }).click()
  await expect(page.getByText('1 of 1 done today')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo: Lights on' })).toBeVisible()
})

/** Monday of this week, so that a shift and the day after it are both on screen. */
const monday = () => {
  const today = new Date(`${day()}T12:00:00Z`)
  return day(-((today.getUTCDay() + 6) % 7))
}

const clockScreen = async (page: Page, browser: Browser, branchId: string, baseURL?: string) => {
  const { pairingCode } = await api(page.request, identityApi.createDevice, {
    body: { name: 'Staff door', kind: 'till' },
    branchId,
  })
  const door = await (await browser.newContext(baseURL ? { baseURL } : {})).newPage()
  await door.goto('/device')
  await door.getByLabel('Pairing code').fill(pairingCode)
  await door.getByRole('button', { name: 'Connect' }).click()
  // Leaving the page earlier would break off the connecting.
  await expect(door.getByRole('button', { name: 'Sara' })).toBeVisible()
  await door.goto('/clock')
  return door
}

async function press(door: Page, name: string, action: string) {
  await door.getByRole('button', { name }).click()
  await door.keyboard.type('2468')
  await door.keyboard.press('Enter')
  await door.getByRole('button', { name: action, exact: true }).click()
  await expect(door.getByRole('status').filter({ hasText: `${name}: ${action}` })).toBeVisible()
}

test('a break is taken and the day ends at the shared screen', async ({ page, browser }) => {
  const company = await signUp(page)
  await waiter(page, company)
  const door = await clockScreen(page, browser, company.branchId)
  await press(door, 'Sara', 'Clock in')
  await press(door, 'Sara', 'Start break')
  await door.getByRole('button', { name: 'Sara' }).click()
  await door.keyboard.type('2468')
  await door.keyboard.press('Enter')
  await expect(door.getByText(/^On break since/)).toBeVisible()
  await door.getByRole('button', { name: 'Someone else' }).click()
  await press(door, 'Sara', 'End break')
  await press(door, 'Sara', 'Clock out')
  await page.goto('/team/attendance')
  await expect(page.getByRole('row', { name: /Sara.*Complete/ })).toBeVisible()
})

test('a manager writes to the team in two languages and sees who has read it', async ({ page, browser }) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)
  await page.goto('/team/announcements')
  await page.getByRole('button', { name: 'Write an announcement' }).first().click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Subject (English)').fill('Friday starts early')
  await panel.getByLabel('Message (English)').fill('Please come at nine.')
  await panel.getByLabel('Subject (العربية)').fill('الجمعة نبدأ مبكرًا')
  await panel.getByLabel('Message (العربية)').fill('يرجى الحضور الساعة التاسعة.')
  await panel.getByRole('button', { name: 'Send to the team' }).click()
  await expect(page.getByRole('row', { name: /Friday starts early.*0 of 1 read/ })).toBeVisible()

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await signIn(phone, sara.email)
  await phone.goto('/my')
  await expect(phone.getByText('Please come at nine.')).toBeVisible()
  await phone.getByRole('region', { name: 'Announcements' }).getByRole('button', { name: 'العربية' }).click()
  await expect(phone.getByText('يرجى الحضور الساعة التاسعة.')).toBeVisible()
  await phone.getByRole('button', { name: 'I have read this' }).click()
  await expect(phone.getByText(/^Read on/)).toBeVisible()

  await expect(page.getByRole('row', { name: /Friday starts early.*1 of 1 read/ })).toBeVisible()
  await page.getByRole('button', { name: 'Friday starts early' }).click()
  await expect(page.getByRole('dialog').getByText('1 person has read it')).toBeVisible()
})

test('training typed for the team shows on the inspection list without typing it again', async ({ page }) => {
  const company = await signUp(page)
  await waiter(page, company)
  await page.goto('/team/training')
  await expect(page.getByText('Nobody here is certified.')).toBeVisible()
  await page.getByRole('button', { name: 'Record a course' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('Course', { exact: true }).selectOption('person_in_charge')
  await panel.getByLabel('Completed on').fill(day())
  await expect(panel.getByText('Usually valid 60 months')).toBeVisible()
  await panel.getByRole('button', { name: 'Sara' }).click()
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText(/Sara, until/)).toBeVisible()

  await expect(async () => {
    await page.goto('/compliance/licences')
    await expect(page.getByText('Person in charge of food safety').first()).toBeVisible()
    const list = await api(page.request, complianceApi.overview, { branchId: company.branchId })
    expect(list.items.find((i) => i.ruleKey === 'pic_dxb')?.state).toBe('valid')
  }).toPass()
})

test('a team is imported from a spreadsheet, and a bad row adds nobody', async ({ page }) => {
  await signUp(page)
  await page.goto('/team/staff')
  await page.getByRole('button', { name: 'Import' }).click()
  const dialog = page.getByRole('dialog')
  const file = (rows: string) => ({
    name: 'team.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(`Name,Job,Phone,Start date,Basic salary\n${rows}`),
  })
  await dialog
    .locator('input[type=file]')
    .setInputFiles(file('Nadia,Waiter,0501112222,05/01/2026,2500\nOmar,Pilot,,,'))
  await dialog.getByRole('button', { name: 'Import 2 rows' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Row 3: this job is not in the list')
  await dialog
    .locator('input[type=file]')
    .setInputFiles(file('Nadia,Waiter,0501112222,05/01/2026,2500\nOmar,Cook,,,'))
  await dialog.getByRole('button', { name: 'Import 2 rows' }).click()
  await expect(page.getByRole('row', { name: /Nadia.*Waiter/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /Omar.*Cook/ })).toBeVisible()
})

test('a shift moves with the keyboard and with a finger', async ({ page, browser }) => {
  test.setTimeout(60_000)
  const company = await signUp(page)
  const sara = await waiter(page, company)
  await api(page.request, peopleApi.saveShift, {
    params: { id: crypto.randomUUID() },
    body: { staffId: sara.staffId, day: monday(), from: '10:00', to: '19:00', job: 'waiter' },
    branchId: company.branchId,
  })
  const shiftDay = async () => {
    const week = await api(page.request, peopleApi.rotaWeek, {
      query: { week: monday() },
      branchId: company.branchId,
    })
    return week.shifts.map((s) => [s.day, s.staffId])
  }
  const after = (days: number) =>
    new Date(Date.parse(`${monday()}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

  await page.goto('/team/rota')
  const handle = page.getByRole('button', { name: /^Move Sara/ })
  await handle.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('status').filter({ hasText: 'Moving to Sara' })).toBeAttached()
  await page.keyboard.press('Enter')
  await expect.poll(shiftDay).toEqual([[after(1), sara.staffId]])

  // Escape puts it back where it was.
  await handle.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: /^Put it on/ })).toHaveCount(0)
  expect(await shiftDay()).toEqual([[after(1), sara.staffId]])

  // A finger drags the handle to the open shifts, two days on.
  const tablet = await browser.newContext({
    viewport: { width: 1194, height: 834 },
    hasTouch: true,
    storageState: await page.context().storageState(),
  })
  const touch = await tablet.newPage()
  await touch.goto('/team/rota')
  const from = await touch.getByRole('button', { name: /^Move Sara/ }).boundingBox()
  const target = await touch
    .getByRole('button', { name: /^Add shift for Open shifts/ })
    .nth(3)
    .boundingBox()
  if (!from || !target) throw new Error('The rota is not on screen')
  const cdp = await tablet.newCDPSession(touch)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 }
  const end = { x: target.x + target.width / 2, y: target.y + target.height / 2 }
  await send('touchStart', start.x, start.y)
  for (let step = 1; step <= 8; step++) {
    await send(
      'touchMove',
      start.x + ((end.x - start.x) * step) / 8,
      start.y + ((end.y - start.y) * step) / 8,
    )
  }
  await send('touchEnd', end.x, end.y)
  await expect.poll(shiftDay).toEqual([[after(3), null]])

  // And a tap on the handle, then a tap on the day. Picking up must move nothing: the tap's own click comes
  // afterwards and would open whatever had slid under the finger.
  const held = touch.getByRole('button', { name: /^Move Open shifts/ })
  await expect(held).toBeVisible()
  const before = await held.boundingBox()
  await held.tap()
  await expect(touch.getByRole('button', { name: /^Put it on/ }).first()).toBeVisible()
  expect(await held.boundingBox()).toEqual(before)
  await expect(touch.getByRole('dialog')).toHaveCount(0)
  await touch
    .getByRole('button', { name: /^Put it on Sara/ })
    .first()
    .tap()
  await expect.poll(shiftDay).toEqual([[after(0), sara.staffId]])
  await tablet.close()
})

test('a venue without internet clocks its people and says what waits for the cloud', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000)
  const cloudPort = Number(new URL(baseURL ?? '').port)
  const cable = await createCable(cloudPort)
  const company = await signUp(page)
  await waiter(page, company)
  await page.goto('/settings/servers')
  await page.getByRole('button', { name: 'Connect a server' }).click()
  await page.getByLabel('Name of the computer').fill('Office PC')
  await page.getByRole('button', { name: 'Get the code' }).click()
  const code = (await page.getByTestId('server-code').innerText()).trim()

  const venueUrl = `http://localhost:${cloudPort + 2}`
  const context = await browser.newContext({ baseURL: venueUrl })
  const venue = await context.newPage()
  await venue.goto('/')
  await venue.getByLabel('Cloud address').fill(cable.url)
  await venue.getByLabel('Code').fill(code)
  await venue.getByRole('button', { name: 'Connect' }).click()
  await expect(venue.getByRole('heading', { name: 'This server is ready' })).toBeVisible({ timeout: 20_000 })
  await api(venue.request, identityApi.login, {
    body: { email: company.email, password: company.password },
  })

  cable.unplug()
  await venue.goto('/team/staff')
  await expect(venue.getByText('No internet. Keep working')).toBeVisible()
  await expect(venue.getByText('Staff files are changed in the cloud.')).toBeVisible()
  await expect(venue.getByRole('button', { name: 'Add staff member' })).toHaveCount(0)
  await expect(venue.getByRole('button', { name: 'Sara' })).toBeVisible()
  await venue.goto('/team/training')
  await expect(venue.getByRole('button', { name: 'Record a course' })).toHaveCount(0)
  await venue.goto('/team/payroll')
  await expect(venue.getByText('This is done in the cloud')).toBeVisible()

  const door = await clockScreen(venue, browser, company.branchId, venueUrl)
  await press(door, 'Sara', 'Clock in')
  await press(door, 'Sara', 'Start break')
  await press(door, 'Sara', 'End break')
  await press(door, 'Sara', 'Clock out')
  await venue.goto('/team/attendance')
  await expect(venue.getByRole('row', { name: /Sara.*Complete/ })).toBeVisible()

  // The line comes back and the cloud has the day.
  cable.plugIn()
  await page.goto('/team/attendance')
  await expect(page.getByRole('row', { name: /Sara.*Complete/ })).toBeVisible({ timeout: 20_000 })

  await page.goto('/settings/servers')
  await page.getByRole('button', { name: 'Move to the cloud' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Move to the cloud' }).click()
  await expect(page.getByRole('row', { name: /Marina.*In the cloud/ })).toBeVisible({ timeout: 20_000 })
  await context.close()
  await cable.close()
})

test('the manager accepts suggested shifts, and nothing is planned before that', async ({ page }) => {
  const company = await signUp(page)
  await waiter(page, company)
  await api(page.request, peopleApi.saveNeeds, {
    body: {
      needs: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        from: 18,
        to: 23,
        job: 'waiter' as const,
        count: 1,
      })),
    },
    branchId: company.branchId,
  })
  await page.goto('/team/rota')
  await expect(page.getByRole('button', { name: 'Suggest shifts' })).toBeEnabled()
  // On a slow line the week on the screen is still the old one for a moment. Nothing may be planned into it.
  await page.route('**/people/rota?**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    await route.continue()
  })
  await page.getByRole('button', { name: 'Next week' }).click()
  await page.getByRole('button', { name: 'Suggest shifts' }).click()
  const panel = page.getByRole('dialog')
  await expect(panel.getByRole('checkbox').first()).toBeVisible()
  await expectGoodPage(page)
  await expect(page.getByText(/shifts? not published/)).toHaveCount(0)
  await panel.getByRole('button', { name: /^Plan \d+ shifts?$/ }).click()
  await expect(page.getByText(/shifts not published$/)).toBeVisible()
})

test('a cook reads the own page in Hindi, and the choice is kept for them only', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)
  await api(page.request, peopleApi.saveDocument, {
    params: { id: crypto.randomUUID() },
    body: { staffId: sara.staffId, kind: 'health_card', expiresOn: day(20) },
  })
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await signIn(phone, sara.email)
  await phone.goto('/my')
  await expect(phone.getByRole('heading', { name: 'Papers running out' })).toBeVisible()
  await expect(phone.locator('link[rel="manifest"]')).toHaveAttribute('href', '/my.webmanifest')
  await phone.getByLabel('Language').selectOption('hi')
  await expect(phone.getByRole('heading', { name: 'मेरा काम' })).toBeVisible()
  await expect(phone.getByText('ब्रांच के टिल या टैबलेट पर हाज़िरी लगाएँ।')).toBeVisible()
  await expect(phone.getByText('हेल्थ कार्ड')).toBeVisible()
  await phone.reload()
  await expect(phone.getByRole('heading', { name: 'मेरा काम' })).toBeVisible()
  await expectGoodPage(phone)

  // Urdu runs from right to left.
  await phone.getByRole('combobox').selectOption('ur')
  await expect(phone.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(phone.getByRole('heading', { name: 'میرا کام' })).toBeVisible()
  await expectGoodPage(phone)
  // Leaving the page gives the screen back its own language.
  await phone.getByRole('link', { name: 'مینو پر واپس' }).click()
  await expect(phone.locator('html')).toHaveAttribute('lang', 'en')
})

test('clocking by phone works at the branch and is refused away from it', async ({ page, browser }) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)
  await api(page.request, peopleApi.saveAttendanceSettings, {
    body: { phoneAllowed: true, latitude: 25.08, longitude: 55.14, radiusMetres: 150 },
    branchId: company.branchId,
  })
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    permissions: ['geolocation'],
    geolocation: { latitude: 25.2, longitude: 55.27 },
  })
  const phone = await context.newPage()
  await signIn(phone, sara.email)
  await phone.goto('/my')
  await phone.getByRole('button', { name: 'Clock in' }).click()
  await expect(phone.getByRole('alert')).toContainText('too far')
  await context.setGeolocation({ latitude: 25.0801, longitude: 55.1401 })
  await phone.getByRole('button', { name: 'Clock in' }).click()
  await expect(phone.getByText(/^Clocked in since/)).toBeVisible()
})

const PAGES = [
  '/team/staff',
  '/team/rota',
  '/team/attendance',
  '/team/leave',
  '/team/payroll',
  '/team/performance',
  '/team/tasks',
  '/team/announcements',
  '/team/training',
  '/my',
]
for (const lang of ['en', 'ar'] as const) {
  test(`every team screen is accessible and fits a phone (${lang})`, async ({ page }) => {
    test.setTimeout(90_000)
    const company = await signUp(page)
    const sara = await waiter(page, company)
    await api(page.request, peopleApi.saveShift, {
      params: { id: crypto.randomUUID() },
      body: { staffId: sara.staffId, day: day(), from: '10:00', to: '19:00', job: 'waiter' },
      branchId: company.branchId,
    })
    await api(page.request, peopleApi.saveChecklist, {
      params: { id: crypto.randomUUID() },
      body: {
        name: 'Opening',
        nameAr: 'الفتح',
        moment: 'opening',
        items: [{ id: crypto.randomUUID(), title: 'Lights on', titleAr: 'تشغيل الإنارة' }],
      },
      branchId: company.branchId,
    })
    const draft = await api(page.request, peopleApi.preparePayroll, { body: { month: month() } })
    if (lang === 'ar') await useArabic(page)
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      for (const path of [...PAGES, `/team/payroll?id=${draft.id}`]) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.getByText(lang === 'en' ? 'Loading' : 'جارٍ التحميل')).toHaveCount(0)
        await expectGoodPage(page)
      }
    }
    await page.goto('/team/staff')
    await page.getByRole('button', { name: lang === 'en' ? 'Sara' : 'سارة' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expectGoodPage(page)
  })
}

test('a swap shows what it would break and what it costs before the manager approves it', async ({
  page,
}) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)
  const omar = crypto.randomUUID()
  await api(page.request, peopleApi.saveStaff, {
    params: { id: omar },
    body: {
      name: 'Omar',
      job: 'waiter',
      homeBranchId: company.branchId,
      branchIds: [company.branchId],
      startDate: '2025-01-05',
    },
  })
  const plan = async (staffId: string, from: string, to: string) => {
    const id = crypto.randomUUID()
    await api(page.request, peopleApi.saveShift, {
      params: { id },
      body: { staffId, day: day(2), from, to, breakMinutes: 0, job: 'waiter' },
      branchId: company.branchId,
    })
    return id
  }
  const shiftId = await plan(sara.staffId, '12:00', '16:00')
  await plan(omar, '14:00', '18:00')
  await api(page.request, peopleApi.publishWeek, { body: { week: day(2) }, branchId: company.branchId })
  // Sara asks Omar; Omar has no sign-in here, so the owner's request stands in for the answer on their phone.
  const owner = company.email
  await signIn(page, sara.email)
  await api(page.request, peopleApi.requestSwap, { body: { shiftId, toStaffId: omar } })
  await signIn(page, owner)

  await page.goto('/team/rota')
  const line = page.getByTestId('swap-check')
  await expect(line).toContainText('overlap')
  await expect(line).toContainText('rest next to this shift')
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/swap-check.png', fullPage: true })

  await useArabic(page)
  await page.goto('/team/rota')
  await expect(page.getByTestId('swap-check')).toContainText('الوردية')
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/swap-check-ar.png', fullPage: true })
})

test('a waiter sees how this month’s tips are shared and their own part', async ({ page }) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)
  const settings = await api(page.request, peopleApi.payrollSettings)
  await api(page.request, peopleApi.savePayrollSettings, {
    body: { ...settings, tipsThroughPayroll: true, serviceChargeShareBp: 5_000 },
  })
  await signIn(page, sara.email)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/my')
  await page.getByRole('tab', { name: 'Pay' }).click()
  const tips = page.getByTestId('my-tips')
  await expect(tips).toContainText('Your tips so far')
  await expect(tips).toContainText('Your service charge so far')
  await expect(page.getByText('Shared by hours worked')).toBeVisible()
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/my-tips.png', fullPage: true })
  await useArabic(page)
  await page.goto('/my')
  await page.getByRole('tab', { name: 'الراتب' }).click()
  await expect(page.getByTestId('my-tips')).toContainText('إكرامياتك حتى الآن')
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/my-tips-ar.png', fullPage: true })
})

test('a manager gives a short lesson, and the waiter reads it in their own language', async ({ page }) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)
  await page.goto('/team/training')
  await page.getByLabel('Who').selectOption(sara.staffId)
  await page.getByRole('button', { name: 'Give lesson' }).click()
  await expect(page.getByTestId('team-lesson')).toContainText('Not read yet')
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/team-lessons.png', fullPage: true })

  await signIn(page, sara.email)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/my')
  await page.getByRole('combobox').selectOption('hi')
  await expect(page.getByText('एक चीज़ और सुझाएँ')).toBeVisible()
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/my-lesson.png', fullPage: true })
  await page.getByRole('button', { name: 'मैंने पढ़ लिया' }).click()
  await expect(page.getByText('एक चीज़ और सुझाएँ')).toHaveCount(0)
})

test('a team message to a day’s shift is written on a phone, in English and in Arabic', async ({ page }) => {
  const company = await signUp(page)
  await waiter(page, company)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/my')
  await page.getByRole('button', { name: 'Write a message' }).click()
  await page.getByLabel('Write a message').fill('Bring your aprons')
  await page.getByLabel('For', { exact: true }).selectOption('day')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByTestId('staff-note')).toContainText('Shift of')
  await expectGoodPage(page)
  await useArabic(page)
  await page.goto('/my')
  await expect(page.getByTestId('staff-note')).toContainText('ورديات')
  await expect(page.getByRole('button', { name: 'كتابة رسالة' })).toBeVisible()
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/team-messages-ar.png', fullPage: true })
})

test('a procedure written in the office is found on a phone, beside the printer check', async ({ page }) => {
  await signUp(page)
  await page.goto('/team/procedures')
  await page.getByRole('button', { name: 'Write a procedure' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('What it is about').fill('Closing the till')
  await dialog.getByLabel('What to do').fill('Count the drawer and write the total.')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Count the drawer and write the total.')).toBeVisible()
  await expectGoodPage(page)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/my')
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await page.getByLabel('What do you need help with?').fill('close the till')
  await page.getByText('Closing the till').click()
  await expect(page.getByText('Count the drawer and write the total.')).toBeVisible()
  await page.getByRole('button', { name: 'Printer does not print' }).click()
  await expect(page.getByTestId('help-check')).toContainText('No venue server is set up here.')
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/staff-help.png', fullPage: true })

  await useArabic(page)
  await page.goto('/my')
  await page.getByRole('button', { name: 'المساعدة', exact: true }).click()
  await page.getByRole('button', { name: 'الطابعة لا تطبع' }).click()
  await expect(page.getByTestId('help-check')).toContainText('خادم الفرع')
  await expectGoodPage(page)
})

test('somebody applies from the public link and is hired, in English and Arabic', async ({
  page,
  browser,
}) => {
  await signUp(page)
  await page.goto('/team/hiring')
  await page.getByRole('button', { name: 'Post an opening' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('What you are looking for').fill('Waiter for evenings')
  await dialog.getByRole('button', { name: 'Save' }).click()
  const link = await page.getByTestId('opening').getByRole('link').getAttribute('href')

  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await guest.goto(new URL(link ?? '').pathname)
  await guest.getByLabel('Your name').fill('Ravi Kumar')
  await guest.getByLabel('Phone').fill('050 123 4567')
  await expect(guest.getByRole('button', { name: 'Send' })).toBeDisabled()
  await guest.getByLabel(/I agree that my details/).check()
  await expectGoodPage(guest)
  await guest.screenshot({ path: '.data/shots/apply.png', fullPage: true })
  await guest.getByRole('button', { name: 'Send' }).click()
  await expect(guest.getByText('Thank you. We have your details.')).toBeVisible()

  await expect(page.getByTestId('applicant')).toContainText('Ravi Kumar')
  await expectGoodPage(page)
  await useArabic(page)
  await page.goto('/team/hiring')
  await expect(page.getByRole('heading', { name: 'التوظيف' })).toBeVisible()
  await expectGoodPage(page)
  await page.getByRole('button', { name: 'توظيف' }).click()
  await expect(page.getByTestId('applicant')).toHaveCount(0)
  await page.goto('/team/staff')
  await expect(page.getByRole('row', { name: /Ravi Kumar/ })).toBeVisible()
  await guest.close()
})

test('the team reads who is coming today, in English and Arabic', async ({ page }) => {
  const company = await signUp(page)
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 3, seats: 6 }] },
    branchId: company.branchId,
  })
  await api(page.request, reservationsApi.book, {
    body: {
      date: day(),
      time: '21:00',
      partySize: 4,
      name: 'Huda',
      phone: '050 123 4567',
      occasion: 'birthday',
      allergies: ['tree_nuts'],
    },
    branchId: company.branchId,
  })
  await page.goto('/host/tonight')
  const party = page.getByTestId('briefing-party')
  await expect(party).toContainText('Allergy:')
  await expect(party).toContainText('Birthday')
  await expectGoodPage(page)
  await page.screenshot({ path: '.data/shots/tonight.png', fullPage: true })
  await useArabic(page)
  await page.goto('/host/tonight')
  await expect(page.getByRole('heading', { name: 'من يأتي اليوم' })).toBeVisible()
  await expect(page.getByTestId('briefing-party')).toContainText('حساسية')
  await expectGoodPage(page)
})

test('a shift is handed over on a phone, signed by the next person and seen by the manager', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)
  const ravi = await waiter(page, company, 'Ravi', 'رافي', '1357')
  const phoneOf = async (email: string) => {
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
    await signIn(phone, email)
    await phone.goto('/my')
    return phone
  }

  const closing = await phoneOf(sara.email)
  await closing.getByRole('button', { name: 'Hand over my shift' }).click()
  const sheet = closing.getByRole('dialog')
  await sheet.getByLabel('What broke').fill('Ice machine stopped')
  await sheet.getByLabel('Who is unhappy').fill('Table 12 waited long')
  await sheet.getByRole('button', { name: 'Hand over', exact: true }).click()
  await expect(closing.getByTestId('handover').getByText('Not read yet')).toBeVisible()
  await expect(closing.getByRole('button', { name: 'I have read it' })).toHaveCount(0)

  const opening = await phoneOf(ravi.email)
  await expect(opening.getByText('Ice machine stopped')).toBeVisible()
  await opening.getByRole('button', { name: 'I have read it' }).click()
  await expect(opening.getByText(/^Read by Ravi,/)).toBeVisible()
  await expectGoodPage(opening)

  await page.goto('/team/handover')
  await expect(page.getByTestId('handover').getByText('Table 12 waited long')).toBeVisible()
  await expect(page.getByText(/^Read by Ravi,/)).toBeVisible()
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'تسليم الوردية' })).toBeVisible()
  await expectGoodPage(page)
  await useArabic(opening)
  await opening.reload()
  await expect(opening.getByRole('button', { name: 'تسليم ورديتي' })).toBeVisible()
  await expectGoodPage(opening)
})

test('a new waiter’s first shift: tasks ticked on the phone, and signed once everything is done', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)
  // Joined today, so that the first shift is offered.
  await api(page.request, peopleApi.saveStaff, {
    params: { id: sara.staffId },
    body: {
      name: 'Sara',
      nameAr: 'سارة',
      job: 'waiter',
      userId: (await api(page.request, peopleApi.getStaff, { params: { id: sara.staffId } })).userId,
      homeBranchId: company.branchId,
      branchIds: [company.branchId],
      startDate: day(),
    },
  })
  await page.goto('/team/first-day')
  await page.getByRole('button', { name: 'Start first shift' }).click()
  await expect(page.getByTestId('first-day').getByText('0 of 8 done')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign off' })).toBeDisabled()
  await expectGoodPage(page)

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await signIn(phone, sara.email)
  await phone.goto('/my')
  await expect(phone.getByRole('heading', { name: 'My first shift' })).toBeVisible()
  await expect(phone.getByRole('link', { name: 'Open the practice till' })).toBeVisible()
  await phone.getByRole('button', { name: 'I know this' }).first().click()
  await expect(phone.getByText('1 of 8 done')).toBeVisible()
  await expect(page.getByTestId('first-day').getByText('1 of 8 done')).toBeVisible()
  await expectGoodPage(phone)

  await useArabic(phone)
  await phone.reload()
  await expect(phone.getByRole('heading', { name: 'ورديتي الأولى' })).toBeVisible()
  await expectGoodPage(phone)
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'الوردية الأولى للموظفين الجدد' })).toBeVisible()
  await expectGoodPage(page)
})

test('the year’s staff costs are listed with the owner’s own prices', async ({ page }) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)
  await api(page.request, peopleApi.saveDocument, {
    params: { id: crypto.randomUUID() },
    body: { staffId: sara.staffId, kind: 'visa', expiresOn: day(60) },
  })
  await page.goto('/team/costs')
  await expect(page.getByText(/Not in the totals until you enter a price:.*Visa/)).toBeVisible()
  await page.getByLabel('Visa', { exact: true }).fill('5500')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByTestId('costs-to-pay')).toContainText('5,500.00')
  await expect(page.getByTestId('cost-person').getByText(/Visa · .*5,500\.00/)).toBeVisible()
  await expectGoodPage(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'ما سيكلّفه كل موظف' })).toBeVisible()
  await expectGoodPage(page)
})

test('somebody who closes late and opens early is shown to the manager', async ({ page }) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)
  for (const [back, from, to] of [
    [4, '17:00', '02:00'],
    [3, '10:00', '18:00'],
    [2, '17:00', '02:00'],
    [1, '10:00', '18:00'],
  ] as const) {
    await api(page.request, peopleApi.correctAttendance, {
      body: {
        staffId: sara.staffId,
        day: day(-back - 1),
        from,
        to,
        breakMinutes: 60,
        reason: 'Clock was down',
      },
      branchId: company.branchId,
    })
  }
  await page.goto('/team/attendance')
  await expect(page.getByTestId('too-much').getByText(/2 times less than 11 hours off/)).toBeVisible()
  await page.getByRole('button', { name: 'Limits' }).click()
  await page.getByRole('dialog').getByLabel('Shortest rest between shifts, hours').fill('8')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Nobody is over your limits.')).toBeVisible()
  await expectGoodPage(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await expectGoodPage(page)
  await useArabic(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'ضغط زائد مؤخراً' })).toBeVisible()
  await expectGoodPage(page)
})

test('how was your shift: one tap, thanked, and the manager sees no week with too few answers', async ({
  page,
  browser,
}) => {
  const company = await signUp(page)
  const sara = await waiter(page, company)
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await signIn(phone, sara.email)
  await phone.goto('/my')
  await expect(phone.getByText(/^No name is kept/)).toBeVisible()
  await expectGoodPage(phone)
  await phone.getByRole('button', { name: 'Hard', exact: true }).click()
  await expect(phone.getByText(/Your answer is in, without your name/)).toBeVisible()
  await phone.reload()
  await expect(phone.getByRole('button', { name: 'Hard', exact: true })).toHaveCount(0)
  await useArabic(phone)
  await phone.reload()
  await expect(phone.getByRole('heading', { name: 'كيف كانت ورديتك؟' })).toBeVisible()
  await expectGoodPage(phone)

  await page.goto('/team/attendance')
  await expect(page.getByTestId('pulse-week').first()).toHaveText('Fewer than five answers')
  await expectGoodPage(page)
})
