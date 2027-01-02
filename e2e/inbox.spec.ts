import { createHmac } from 'node:crypto'
import { floorApi, guestsApi, inboxApi, orderingApi, reservationsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

// The branch's day starts at 05:00 in the UAE, which is 01:00 UTC.
const today = () => new Date(Date.now() - 3_600_000).toISOString().slice(0, 10)
const tomorrow = () => new Date(Date.now() + 23 * 3_600_000).toISOString().slice(0, 10)

async function venue(page: Page) {
  const owner = await signUp(page)
  const { branchId } = owner
  await api(page.request, floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', nameAr: 'الصالة', count: 4, seats: 4 }] },
    branchId,
  })
  await api(page.request, inboxApi.saveAccount, {
    params: { branchId },
    body: { channel: 'whatsapp', provider: 'test', phoneNumberId: branchId.slice(-12), appSecret: 'meta' },
  })
  const {
    items: [account],
  } = await api(page.request, inboxApi.accounts, { params: { branchId } })
  const hook = new URL(account?.webhookUrl ?? '').pathname
  let n = 0
  /** A guest writes on WhatsApp, as Meta reports it. */
  const guestWrites = async (from: string, body: string, name: string) => {
    const raw = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: branchId.slice(-12) },
                contacts: [{ wa_id: from, profile: { name } }],
                messages: [
                  {
                    from,
                    id: `wamid.${branchId}.${++n}`,
                    timestamp: String(Math.floor(Date.now() / 1_000)),
                    type: 'text',
                    text: { body },
                  },
                ],
              },
            },
          ],
        },
      ],
    })
    const response = await page.request.post(hook, {
      data: Buffer.from(raw),
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': `sha256=${createHmac('sha256', 'meta').update(raw).digest('hex')}`,
      },
    })
    expect(response.status()).toBe(200)
  }
  return { ...owner, guestWrites }
}

/** A regular with a sesame allergy and a booking tonight. */
async function regular(page: Page, branchId: string) {
  const guest = await api(page.request, guestsApi.create, {
    body: { name: 'Yusuf Demir', phones: ['0503330001'] },
    branchId,
  })
  await api(page.request, guestsApi.setAllergies, {
    params: { id: guest.id },
    body: { allergies: [{ allergen: 'sesame', note: null }], consent: true },
    branchId,
  })
  await api(page.request, reservationsApi.book, {
    body: { date: tomorrow(), time: '20:00', partySize: 2, name: 'Yusuf Demir', phone: '0503330001' },
    branchId,
  })
}

test('the phone rings on the host screen, who it is appears, and a table is booked for them', async ({
  page,
}) => {
  const { branchId } = await venue(page)
  await regular(page, branchId)
  await page.goto('/host')
  await page.getByRole('button', { name: 'Incoming call' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Caller’s number').fill('050 333 0001')
  await dialog.getByRole('button', { name: 'Show who it is' }).click()

  const call = page.getByRole('region', { name: 'Call from Yusuf Demir' })
  await expect(call.getByText('Sesame')).toBeVisible()
  await expect(call.getByRole('list', { name: 'Bookings' })).toContainText('20:00')
  await expectGoodPage(page)

  await call.getByLabel('Note about this call').fill('Wants the window table')
  await call.getByRole('button', { name: 'Save note' }).click()
  await expect(page.getByText('Note saved').first()).toBeVisible()

  await call.getByRole('button', { name: 'Book a table' }).click()
  await expect(dialog.getByLabel('Name')).toHaveValue('Yusuf Demir')
  await expect(dialog.getByLabel('Phone')).toHaveValue('+971503330001')
  await dialog.getByLabel('Another time').fill('21:00')
  await dialog.getByRole('button', { name: 'Book table' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('[data-reservation="Yusuf Demir"]')).toContainText('21:00')
  const day = await api(page.request, reservationsApi.day, { query: { date: today() }, branchId })
  expect(day.reservations).toHaveLength(1)

  // The order opens in the caller's name, with their allergy already on it.
  await call.getByRole('button', { name: 'Take an order' }).click()
  await expect(page).toHaveURL(/\/pos\/order\//)
  await expect(page.getByText('Allergy at this table: sesame')).toBeVisible()
  // On the order screen the call folds away, so that taking the order and the bill are not covered.
  await expect(call.getByRole('button', { name: 'Show' })).toBeVisible()
  await page.screenshot({ path: '.data/shots/call-order.png' })

  await call.getByRole('button', { name: 'Close' }).click()
  await expect(call).toHaveCount(0)
})

test('on a phone the call card is small, stays away once closed, and shows the booking’s allergy', async ({
  page,
}) => {
  const { branchId } = await venue(page)
  await regular(page, branchId)
  await api(page.request, reservationsApi.book, {
    body: {
      date: today(),
      time: '23:30',
      partySize: 2,
      name: 'Sara',
      phone: '0505557777',
      allergies: ['peanuts'],
    },
    branchId,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await api(page.request, inboxApi.incomingCall, { body: { phone: '0505557777' }, branchId })
  await page.goto('/host')
  const call = page.getByRole('region', { name: 'Call from Sara' })
  // Folded: one row at the top, which says there is something to read.
  await expect(call.getByRole('button', { name: 'Show' })).toBeVisible()
  expect((await call.boundingBox())?.height).toBeLessThan(200)
  await expect(call).toContainText('Has allergies')
  await call.getByRole('button', { name: 'Show' }).click()
  await expect(call.getByText('Peanuts')).toBeVisible()
  await expectGoodPage(page)
  await call.getByRole('button', { name: 'Close' }).click()
  await expect(call).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(call).toHaveCount(0)
})

test('the caller changes their booking, then cancels it, from the call window', async ({ page }) => {
  const { branchId } = await venue(page)
  await regular(page, branchId)
  const booked = async () =>
    (await api(page.request, reservationsApi.day, { query: { date: tomorrow() }, branchId })).reservations[0]
  await page.goto('/host')
  await page.getByRole('button', { name: 'Incoming call' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Caller’s number').fill('0503330001')
  await dialog.getByRole('button', { name: 'Show who it is' }).click()
  const call = page.getByRole('region', { name: 'Call from Yusuf Demir' })
  const bookings = call.getByRole('list', { name: 'Bookings' })

  await bookings.getByRole('button', { name: /20:00/ }).click()
  await dialog.getByRole('button', { name: 'Change' }).click()
  await dialog.getByRole('button', { name: '4', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect.poll(async () => (await booked())?.partySize).toBe(4)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(bookings).toContainText('4 guests')

  await bookings.getByRole('button', { name: /20:00/ }).click()
  await dialog.getByRole('button', { name: 'Cancel booking' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(bookings).toHaveCount(0)
  expect((await booked())?.status).toBe('cancelled')
})

test('a WhatsApp message is read, taken, answered, noted and finished', async ({ page }) => {
  const { branchId, guestWrites } = await venue(page)
  await page.goto('/inbox')
  await expect(page.getByText('Nothing waiting')).toBeVisible()
  await guestWrites('971502220001', 'Do you have a terrace?', 'Omar')

  const menu = page.getByRole('navigation').first()
  await expect(menu.getByText('1 unread conversation')).toBeAttached()
  await page.getByRole('button', { name: /Omar/ }).click()
  const conversation = page.getByRole('list', { name: 'Messages' })
  await expect(conversation).toContainText('Do you have a terrace?')
  await expect(menu.getByText('1 unread conversation')).toHaveCount(0)
  await expect(page.getByText(/Goes by WhatsApp/)).toBeVisible()

  await page.getByLabel('Taken care of by').selectOption({ label: 'Huda' })
  await page.getByLabel('Your message').fill('Yes, and it is shaded.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const sent = conversation.locator('[data-direction="out"]')
  await expect(sent).toContainText('Yes, and it is shaded.')
  await expect(sent).toContainText('Sent')

  await page.getByRole('button', { name: 'Note', exact: true }).click()
  await page.getByLabel('Your note').fill('Comes on Fridays')
  await page.getByRole('button', { name: 'Save note' }).click()
  await expect(conversation.locator('[data-direction="note"]')).toContainText('Comes on Fridays')

  await conversation.getByRole('button', { name: 'Keep as feedback' }).click()
  const feedback = page.getByRole('dialog')
  await feedback.getByLabel('How was it for the guest?').selectOption('4')
  await feedback.getByRole('button', { name: 'Save feedback' }).click()
  await expect(page.getByText('Saved to feedback').first()).toBeVisible()
  expect(
    (await api(page.request, guestsApi.feedback, { query: { show: 'all' }, branchId })).items,
  ).toMatchObject([{ rating: 4 }])

  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible()
  await expect(page.getByText('Nothing waiting')).toBeVisible()

  await page.getByRole('button', { name: 'New message' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Phone number').fill('0504440000')
  await dialog.getByRole('button', { name: 'Open conversation' }).click()
  await expect(page.getByText('only approved texts can be sent')).toBeVisible()
})

test('a manager connects a phone system, rewords a message and keeps the lists', async ({ page }) => {
  await signUp(page)
  await page.goto('/inbox')
  await page.getByRole('link', { name: 'Connect', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Calls and messages' })).toBeVisible()

  const sms = page.locator('section', { has: page.getByRole('heading', { name: 'SMS', exact: true }) })
  await sms.getByLabel('Send through').selectOption('test')
  await sms.getByLabel('Sender name').fill('PALM')
  await sms.getByRole('button', { name: 'Save SMS' }).click()
  await expect(sms.getByText('Connected', { exact: true })).toBeVisible()

  await page.getByRole('tab', { name: 'Phone system' }).click()
  await page.getByLabel('Name, such as “Front desk”').fill('Front desk')
  await page.getByRole('button', { name: 'Connect phone system' }).click()
  const secret = page.getByRole('dialog', { name: 'Copy the secret now' })
  await expect(secret).toContainText('/api/inbox/phone/')
  await secret.getByRole('button', { name: 'I have copied it' }).click()
  await expect(page.getByText('Nothing received yet')).toBeVisible()

  await page.getByRole('tab', { name: 'Message wording' }).click()
  await page.getByLabel('Which message').selectOption('table_ready')
  await page.getByRole('textbox', { name: 'English' }).fill('Hello {name}, come on up.')
  await expect(page.getByText('Hello Noor, come on up.')).toBeVisible()
  await page.getByRole('button', { name: 'Save wording' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
  await page.getByRole('textbox', { name: 'English' }).fill('Table {number}')
  await page.getByRole('button', { name: 'Save wording' }).click()
  await expect(page.getByText('Use only the words in curly brackets listed above the text.')).toBeVisible()

  await page.getByRole('tab', { name: 'Ready replies' }).click()
  await page.getByRole('button', { name: 'Add ready reply' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Title', { exact: true }).fill('Parking')
  await dialog.getByRole('textbox', { name: 'English' }).fill('Parking is free after 6 pm.')
  await dialog.getByRole('textbox', { name: 'Arabic', exact: true }).fill('المواقف مجانية بعد السادسة مساءً.')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'Parking' })).toBeVisible()

  await page.getByRole('tab', { name: 'Do not call' }).click()
  await page.getByLabel('Phone number').fill('0505550002')
  await page.getByRole('button', { name: 'Add number' }).click()
  await expect(page.getByRole('row', { name: /555 0002/ })).toBeVisible()
  await page.getByLabel('Import from Excel or CSV').setInputFiles({
    name: 'register.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Number\n0505550003\n0505550004\n'),
  })
  await page
    .getByRole('button', { name: 'Import 2 numbers' })

    .click()
  await expect(page.getByText('3 numbers')).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`calls and messages are accessible and fit a phone (${lang})`, async ({ page }) => {
    if (lang === 'ar') await useArabic(page)
    const { branchId, guestWrites } = await venue(page)
    await regular(page, branchId)
    await guestWrites(
      '971503330001',
      lang === 'ar' ? 'هل عندكم جلسة خارجية؟' : 'A table outside tonight?',
      'Yusuf',
    )
    const { items } = await api(page.request, inboxApi.threads, { query: { show: 'all' }, branchId })
    const thread = items.find((i) => i.phone === '+971503330001')?.id ?? ''
    await api(page.request, inboxApi.saveReply, {
      params: { id: crypto.randomUUID() },
      body: { title: 'Parking', titleAr: 'المواقف', bodyEn: 'Free after 6.', bodyAr: 'مجانية بعد 6.' },
    })
    await api(page.request, inboxApi.addLine, { body: { name: 'Front desk', system: 'yeastar' }, branchId })
    await api(page.request, inboxApi.addDoNotCall, {
      body: { numbers: ['0505550002'], source: 'staff' },
    })
    const loading = page.getByText(lang === 'en' ? 'Loading' : 'جارٍ التحميل')
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      for (const path of ['/inbox', `/inbox?thread=${thread}`, '/settings/messages']) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(loading).toHaveCount(0)
        await expectGoodPage(page)
      }
      const tabs = page.getByRole('tab')
      for (let i = 1; i < (await tabs.count()); i++) {
        await tabs.nth(i).click()
        await expect(loading).toHaveCount(0)
        await expectGoodPage(page)
      }
      await api(page.request, inboxApi.incomingCall, { body: { phone: '0503330001' }, branchId })
      await page.goto('/host')
      // Rung twice by the second size, and still one caller.
      await expect(page.getByRole('complementary').locator('section')).toHaveCount(1)
      await expect(page.getByRole('complementary')).toContainText('Yusuf Demir')
      await expectGoodPage(page)
    }
  })
}

const WORDS = {
  en: {
    incoming: 'Incoming call',
    number: 'Caller’s number',
    show: 'Show who it is',
    book: 'Book a table',
    name: 'Name',
    phone: 'Phone',
    date: 'Date',
    time: 'Another time',
    nuts: 'tree nuts',
    more: 'Notes and wishes',
    notes: 'Notes',
    confirm: 'Book table',
    arrived: 'Arrived',
    badge: 'Allergy: tree nuts',
    bookings: 'Bookings',
    cardNuts: 'Tree nuts',
    warning: 'Allergy check',
    anyway: 'Add anyway, guest agrees',
    send: 'Send',
    table: 'Allergy at this table: tree nuts',
    kitchen: 'ALLERGY: tree nuts',
    dish: 'Margherita',
  },
  ar: {
    incoming: 'مكالمة واردة',
    number: 'رقم المتصل',
    show: 'عرض المتصل',
    book: 'حجز طاولة',
    name: 'الاسم',
    phone: 'الهاتف',
    date: 'التاريخ',
    time: 'وقت آخر',
    nuts: 'المكسرات',
    more: 'ملاحظات وطلبات',
    notes: 'ملاحظات',
    confirm: 'تأكيد الحجز',
    arrived: 'وصل',
    badge: 'حساسية: المكسرات',
    bookings: 'الحجوزات',
    cardNuts: 'المكسرات',
    warning: 'تنبيه حساسية',
    anyway: 'إضافة، الضيف موافق',
    send: 'إرسال',
    table: 'حساسية على هذه الطاولة: المكسرات',
    kitchen: 'حساسية: المكسرات',
    dish: 'مارغريتا',
  },
} as const

for (const lang of ['en', 'ar'] as const) {
  test(`an allergy told on the phone stops the dish and reaches the kitchen (${lang})`, async ({ page }) => {
    const w = WORDS[lang]
    if (lang === 'ar') await useArabic(page)
    const company = await signUp(page)
    const { branchId } = company
    await stockVenue(company)
    await page.goto('/host')
    await page.getByRole('button', { name: w.incoming }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(w.number).fill('050 444 0002')
    await dialog.getByRole('button', { name: w.show }).click()
    await page.getByRole('button', { name: w.book }).click()
    await dialog.getByLabel(w.name, { exact: true }).fill('Layla')
    await dialog.getByLabel(w.date, { exact: true }).fill(tomorrow())
    await dialog.getByLabel(w.time).fill('21:00')
    await dialog.getByRole('button', { name: w.nuts, exact: true }).click()
    await dialog.getByText(w.more).click()
    await dialog.getByLabel(w.notes, { exact: true }).fill('Carries an EpiPen')
    await dialog.getByRole('button', { name: w.confirm }).click()
    await expect(dialog).toHaveCount(0)

    await page.goto(`/host?date=${tomorrow()}`)
    const row = page.locator('[data-reservation="Layla"]')
    await expect(row).toContainText(w.badge)
    // The next time they ring, the card says it before anybody has to ask.
    await page.getByRole('button', { name: w.incoming }).click()
    await page.getByRole('dialog').getByLabel(w.number).fill('050 444 0002')
    await page.getByRole('dialog').getByRole('button', { name: w.show }).click()
    const card = page.getByRole('list', { name: w.bookings })
    await expect(card.getByText(w.cardNuts, { exact: true })).toBeVisible()
    await page.screenshot({ path: `.data/shots/call-card-allergy-${lang}.png` })
    await page.goto(`/host?date=${tomorrow()}`)
    await expectGoodPage(page)
    await row.getByRole('button', { name: w.arrived }).click()

    const seated = async () => (await api(page.request, orderingApi.board, { branchId })).orders[0]?.id
    await expect.poll(seated).toBeTruthy()
    await page.goto(`/pos/order/${await seated()}`)
    await expect(page.getByText(w.table)).toBeVisible()
    await expect(page.getByText('Carries an EpiPen')).toBeVisible()
    await page.getByRole('button', { name: new RegExp(`^${w.dish}`) }).click()
    await page.getByRole('button', { name: 'Cashew pesto', exact: true }).click()
    const warning = page.getByRole('dialog', { name: w.warning })
    await expect(warning).toContainText(w.nuts)
    await warning.getByRole('button', { name: w.anyway }).click()
    await page.getByRole('button', { name: w.send, exact: true }).click()

    await expect
      .poll(
        async () => (await api(page.request, orderingApi.kitchen, { query: {}, branchId })).tickets.length,
      )
      .toBe(1)
    await page.goto('/pos/kitchen')
    await expect(page.getByText(w.kitchen)).toBeVisible()
    await expect(page.getByText('Carries an EpiPen')).toBeVisible()
    await page.screenshot({ path: `.data/shots/booking-allergy-kitchen-${lang}.png` })
  })
}
