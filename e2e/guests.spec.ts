import { guestsApi, orderingApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

test('a guest is added, their allergy is recorded and whoever serves them sees it', async ({ page }) => {
  await signUp(page)
  await page.goto('/guests')
  await expect(page.getByText('No guests yet')).toBeVisible()
  await page.getByRole('button', { name: 'Add guest' }).first().click()
  const panel = page.getByRole('dialog')
  await panel.getByRole('button', { name: 'Add guest' }).click()
  await expect(panel.getByText('This is needed.').first()).toBeVisible()
  await panel.getByLabel('Name').fill('Mohammed Al Mansoori')
  await panel.getByLabel('Phone').fill('050 765 4321')
  await panel.getByRole('button', { name: 'Details' }).click()
  await panel.getByRole('button', { name: 'Onion', exact: true }).click()
  await panel.getByRole('button', { name: 'Add guest' }).click()
  await expect(page.getByRole('heading', { name: 'Mohammed Al Mansoori' })).toBeVisible()

  await page.getByRole('button', { name: 'Change allergies' }).click()
  await panel.getByRole('button', { name: 'Peanuts' }).click()
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(panel.getByText('The guest has to agree')).toBeVisible()
  await panel.getByLabel('The guest agrees to this').click()
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(panel).toHaveCount(0)
  await expect(page.getByText('Peanuts', { exact: true }).first()).toBeVisible()

  // Found by an Arabic spelling, and by part of the number.
  await page.goto('/guests')
  await page.getByLabel('Name, phone or regular number').fill('محمد المنصوري')
  await expect(page.getByRole('row', { name: /Mohammed Al Mansoori/ })).toBeVisible()
  await page.getByLabel('Name, phone or regular number').fill('765 43')
  await expect(page.getByRole('row', { name: /Mohammed Al Mansoori/ })).toBeVisible()

  await page.goto('/find-guest')
  await page.getByLabel('Regular number, phone or name').fill('4321')
  await expect(page.getByText('Mohammed Al Mansoori')).toBeVisible()
  await expect(page.getByText('Peanuts')).toBeVisible()
  await expect(page.getByText('Leave out: Onion')).toBeVisible()
})

test('a guest signs up from the table card, rates the visit and the manager answers', async ({
  page,
  browser,
}) => {
  await signUp(page)
  const [link] = await api(page.request, guestsApi.joinLinks)
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await phone.goto(`/join/${link?.code}`)
  await phone.getByLabel('Your name').fill('Noor')
  await phone.getByLabel('Mobile number').fill('0501234567')
  await phone.getByRole('checkbox').click()
  await phone.getByRole('button', { name: 'Get my number' }).click()
  // Offers only count once the code sent to the number is entered.
  await expect(phone.getByRole('heading', { name: 'Enter the code' })).toBeVisible()
  await phone.getByLabel('Six-digit code').fill('000000')
  await phone.getByRole('button', { name: 'Confirm' }).click()
  await expect(phone.getByText('This code is not right or has run out.')).toBeVisible()
  // The page never says the number: the till does, once the guest gives their phone number.
  const { items } = await api(page.request, guestsApi.list, { query: {} })
  const number = items.find((g) => g.name === 'Noor')?.regularNumber
  expect(number).toMatch(/^\d{4,}$/)

  await phone.goto(`/rate/${link?.code}`)
  await phone.getByRole('button', { name: '2 stars' }).click()
  await phone.getByLabel('Anything to tell us?').fill('The soup was cold')
  await phone.getByLabel('Your mobile, if you want a reply (optional)').fill('0501234567')
  await phone.getByRole('button', { name: 'Send' }).click()
  await expect(phone.getByRole('heading', { name: 'Thank you' })).toBeVisible()

  await page.goto('/guests/feedback')
  await expect(page.getByText('The soup was cold')).toBeVisible()
  await page.getByRole('button', { name: 'Answer' }).click()
  await page.getByLabel('What did you do?').fill('Called and apologised')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Nothing to answer')).toBeVisible()

  await page.goto('/guests')
  await page
    .getByRole('link', { name: 'Noor' })
    .or(page.getByRole('button', { name: 'Noor' }))
    .click()
  await expect(page.getByText(`Regular no. ${number}`)).toBeVisible()
  await page.getByRole('tab', { name: 'Consent and privacy' }).click()
  await expect(page.getByText('Sign-up page').first()).toBeVisible()
})

test('an owner sets up loyalty, issues a gift card and schedules a lawful campaign', async ({ page }) => {
  await signUp(page)
  await page.goto('/guests/loyalty')
  await page.getByLabel('Points for each dirham').fill('1')
  await page.getByRole('button', { name: 'Save programme' }).click()
  await expect(page.getByText('Saved').first()).toBeVisible()
  await page.getByRole('button', { name: 'Add reward' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('AED 20 off')
  await dialog.getByLabel('Earned with').selectOption('points')
  await dialog.getByLabel('Points needed').fill('200')
  await dialog.getByLabel('The guest gets').selectOption('amount')
  await dialog.getByLabel('Amount off').fill('20')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('row', { name: /AED 20 off.*200 points/ })).toBeVisible()

  await page.goto('/guests/credit')
  await page.getByRole('button', { name: 'Give one away' }).first().click()
  await dialog.getByLabel('Amount').fill('150')
  await dialog.getByRole('button', { name: 'Give one away' }).click()
  const code = (await page.getByTestId('code').innerText()).trim()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Check a code' }).click()
  await dialog.getByLabel('Code').fill(code)
  await dialog.getByRole('button', { name: 'Check a code' }).click()
  await expect(dialog.getByRole('status')).toContainText('150.00')

  await page.goto('/guests/marketing')
  await page.getByRole('button', { name: 'Sending rules' }).click()
  await dialog.getByRole('switch').click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'New campaign' }).click()
  await dialog.getByLabel('Campaign name').fill('Weekend')
  await dialog.getByLabel('Message in English').fill('Wine night on Friday')
  await dialog.getByLabel('Message in Arabic').fill('ليلة الجمعة')
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  await dialog.getByLabel('Send at').fill(`${tomorrow}T12:00`)
  await dialog.getByRole('button', { name: 'Schedule campaign' }).click()
  await expect(dialog.getByText('Alcohol may not be advertised')).toBeVisible()
  await dialog.getByLabel('Message in English').fill('Fresh dates dessert this Friday')
  await dialog.getByRole('button', { name: 'Schedule campaign' }).click()
  await expect(page.getByText('Weekend')).toBeVisible()
  await expect(page.getByText('Scheduled')).toBeVisible()
})

test('a list is imported from a file', async ({ page }) => {
  await signUp(page)
  await page.goto('/guests')
  await page.getByRole('button', { name: 'Import' }).click()
  const panel = page.getByRole('dialog')
  await panel.getByLabel('File').setInputFiles({
    name: 'guests.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Name,Mobile\nAmal,0502220001\nBadr,0502220002\nNo phone,12\n'),
  })
  await panel.getByRole('button', { name: 'Check the file' }).click()
  await expect(panel.getByText('2 new, 0 already known, 1 skipped')).toBeVisible()
  await panel.getByRole('button', { name: 'Import guests' }).click()
  await expect(page.getByRole('row', { name: /Amal/ })).toBeVisible()
})

for (const lang of ['en', 'ar'] as const) {
  test(`guest screens are accessible and fit a phone (${lang})`, async ({ page }) => {
    test.setTimeout(90_000)
    if (lang === 'ar') await useArabic(page)
    await signUp(page)
    const guest = await api(page.request, guestsApi.create, {
      body: {
        name: 'فاطمة حسن',
        phones: ['0503330009'],
        language: 'ar',
        tags: ['terrace'],
        avoids: ['onion'],
      },
    })
    await api(page.request, guestsApi.setAllergies, {
      params: { id: guest.id },
      body: { allergies: [{ allergen: 'sesame' }], consent: true },
    })
    await api(page.request, guestsApi.setMarketing, { params: { id: guest.id }, body: { channels: ['sms'] } })
    const [link] = await api(page.request, guestsApi.joinLinks)
    const paths = [
      '/guests',
      `/guests/${guest.id}`,
      '/guests/today',
      '/guests/slipping',
      '/guests/loyalty',
      '/guests/credit',
      '/guests/marketing',
      '/guests/feedback',
      '/find-guest',
      '/print/guest-cards',
      `/join/${link?.code}`,
      `/rate/${link?.code}`,
      '/unsubscribe/none',
    ]
    for (const size of [
      { width: 1366, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size)
      for (const path of paths) {
        await page.goto(path)
        await expect(page.getByRole('heading').first()).toBeVisible()
        await expect(page.getByText(lang === 'en' ? 'Loading' : 'جارٍ التحميل')).toHaveCount(0)
        await expectGoodPage(page)
      }
    }
  })
}

test('a guest is put on an order in two taps, and by their own card', async ({ page }) => {
  test.setTimeout(60_000)
  const { branchId } = await signUp(page)
  const guest = await api(page.request, guestsApi.create, {
    branchId,
    body: { name: 'Layla Hassan', phones: ['0501234567'] },
  })
  const open = () => api(page.request, orderingApi.openOrder, { branchId, body: { channel: 'counter' } })

  await page.goto(`/pos/order/${(await open()).id}`)
  await page.getByRole('button', { name: 'Guest', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Find a regular: name, phone or number').fill('Layla')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Layla Hassan/ })
    .click()
  await expect(page.getByText('Layla Hassan')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Guest', exact: true })).toHaveCount(0)

  // Their card, read by a barcode reader, which types like a keyboard and presses Enter.
  await page.goto(`/print/guest-cards?guest=${guest.id}`)
  await expect(page.getByRole('img', { name: 'Card code' })).toBeVisible()
  await page.goto(`/pos/order/${(await open()).id}`)
  await expect(page.getByRole('button', { name: 'Guest', exact: true })).toBeVisible()
  await page.keyboard.type(`G-${guest.regularNumber}`)
  await page.keyboard.press('Enter')
  await expect(page.getByText('Layla Hassan')).toBeVisible()
  await expectGoodPage(page)
})

test('the owner says one sentence, sees who and what, and approves', async ({ page }) => {
  const { branchId } = await signUp(page)
  for (const [i, name] of ['Sara', 'Omar'].entries()) {
    const guest = await api(page.request, guestsApi.create, {
      body: { name, phones: [`050123000${i}`] },
      branchId,
    })
    await api(page.request, guestsApi.setMarketing, {
      params: { id: guest.id },
      body: { channels: ['whatsapp'] },
      branchId,
    })
  }
  await api(page.request, guestsApi.saveMarketingSettings, {
    body: { from: '09:00', to: '18:00', maxPerWeek: 2, approvalConfirmed: true },
    branchId,
  })
  await page.goto('/guests/marketing')
  await page.getByRole('button', { name: 'Ask the assistant' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Quiet Mondays' }).click()
  await dialog.getByRole('button', { name: 'Propose' }).click()
  await expect(dialog.getByText('To whom: 2 of 2')).toBeVisible()
  await expect(dialog.getByLabel('Message in English')).toHaveValue(/Monday/)
  await dialog.getByRole('checkbox', { name: 'Omar' }).click()
  await expect(dialog.getByText('To whom: 1 of 2')).toBeVisible()
  await expectGoodPage(page)
  await dialog.getByRole('button', { name: 'Approve and send to 1' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Quiet Mondays')).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  await useArabic(page)
  await page.reload()
  await page.getByRole('button', { name: 'اسأل المساعد' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'يوم الاثنين هادئ' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'اقتراح' }).click()
  await expect(page.getByRole('dialog').getByRole('checkbox', { name: 'Sara' })).toBeVisible()
  await expectGoodPage(page)
})

for (const lang of ['en', 'ar'] as const) {
  test(`a member brings a friend, who is told what they get (${lang})`, async ({ page, browser }) => {
    await signUp(page)
    await page.goto('/guests/loyalty')
    await page.getByLabel('To the member').fill('20')
    await page.getByLabel('To the friend').fill('15')
    await page.getByLabel('Smallest first bill that counts').fill('50')
    await page.getByRole('button', { name: 'Save' }).first().click()
    await expect(page.getByText('Saved').first()).toBeVisible()
    await expectGoodPage(page)
    const [link] = await api(page.request, guestsApi.joinLinks)
    const words =
      lang === 'en'
        ? {
            name: 'Your name',
            phone: 'Mobile number',
            submit: 'Get my number',
            code: 'Six-digit code',
            confirm: 'Confirm',
            title: 'Bring a friend',
            invited: /A friend invited you/,
          }
        : {
            name: 'اسمك',
            phone: 'رقم الهاتف المتحرك',
            submit: 'احصل على رقمي',
            code: 'الرمز المكوّن من ستة أرقام',
            confirm: 'تأكيد',
            title: 'ادعُ صديقاً',
            invited: /دعاك صديق/,
          }
    const signUpAt = async (url: string, name: string, number: string) => {
      const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
      if (lang === 'ar') await useArabic(phone)
      await phone.goto(url)
      await phone.getByLabel(words.name).fill(name)
      await phone.getByLabel(words.phone).fill(number)
      const answered = phone.waitForResponse(
        (r) => r.url().includes('/guest/join/') && r.request().method() === 'POST',
      )
      await phone.getByRole('button', { name: words.submit }).click()
      const { testCode } = await (await answered).json()
      await phone.getByLabel(words.code).fill(testCode)
      await phone.getByRole('button', { name: words.confirm }).click()
      await expect(phone.getByRole('heading', { name: words.title })).toBeVisible()
      return phone
    }
    const member = await signUpAt(`/join/${link?.code}`, 'Noor', '0501234567')
    const url = (await member.getByTestId('friend-link').innerText()).trim()
    await expectGoodPage(member)
    await member.screenshot({ path: `.data/shots/friend-member-${lang}.png`, fullPage: true })
    const friend = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
    if (lang === 'ar') await useArabic(friend)
    await friend.goto(url)
    await expect(friend.getByText(words.invited)).toBeVisible()
    await expectGoodPage(friend)
    await friend.screenshot({ path: `.data/shots/friend-invited-${lang}.png`, fullPage: true })
  })
}
