import { guestOrderingApi, publicPageApi, reservationsApi } from '@mubinflow/contracts'
import type { Page } from '@playwright/test'
import { api, expect, expectGoodPage, signUp, test } from './support/fixtures.ts'
import { stockVenue } from './support/venue.ts'

/** Set MF_LOOK to a folder to keep pictures of these journeys and look at them. */
const look = async (page: Page, name: string) => {
  if (process.env.MF_LOOK) await page.screenshot({ path: `${process.env.MF_LOOK}/${name}.png` })
}

async function venue(page: Page) {
  const company = await signUp(page)
  const { branchId } = company
  await stockVenue(company)
  const {
    url: _url,
    paused: _paused,
    busy: _busy,
    ...shop
  } = await api(page.request, guestOrderingApi.getShop, { branchId })
  await api(page.request, guestOrderingApi.saveShop, {
    body: { ...shop, enabled: true, pickup: true },
    branchId,
  })
  const rules = await api(page.request, reservationsApi.getRules, { branchId })
  await api(page.request, reservationsApi.saveRules, { body: { ...rules, online: true }, branchId })
  return company
}

for (const arabic of [false, true]) {
  const words = arabic
    ? {
        publish: 'نشر الصفحة',
        save: 'حفظ الصفحة',
        saved: 'تم الحفظ',
        dineIn: 'الأكل في المطعم',
        pickup: 'استلام',
        chat: 'تحدث معنا',
        booked: 'حجزوا',
        yours: 'حجوزاتك',
        contactUp: 'انقل «المحادثة والاتصال» للأعلى',
        hours: 'أوقات الحجز',
        bookName: 'الاسم',
        bookPhone: 'الهاتف',
        bookIt: 'احجز طاولتي',
        told: /الفول السوداني/,
        peanuts: 'الفول السوداني',
        saveAllergies: 'حفظ حساسياتي',
        download: 'تنزيل بياناتي',
        account: 'حسابي',
        name: 'اسمك',
        mobile: 'رقم الهاتف المتحرك',
        sendCode: 'أرسل لي رمزاً',
        code: 'الرمز',
        signIn: 'تسجيل الدخول',
        signOut: 'تسجيل الخروج',
      }
    : {
        publish: 'Publish the page',
        save: 'Save page',
        saved: 'Saved',
        dineIn: 'Dine in',
        pickup: 'Pick-up',
        chat: 'Chat with us',
        booked: 'Booked',
        yours: 'Your bookings',
        contactUp: 'Move Chat and call up',
        hours: 'Booking times',
        bookName: 'Name',
        bookPhone: 'Phone',
        bookIt: 'Book my table',
        told: /peanuts/i,
        peanuts: 'Peanuts',
        saveAllergies: 'Save my allergies',
        download: 'Download my data',
        account: 'My account',
        name: 'Your name',
        mobile: 'Mobile number',
        sendCode: 'Send me a code',
        code: 'Code',
        signIn: 'Sign in',
        signOut: 'Sign out',
      }
  test(`the owner publishes the page and a guest from Instagram chooses (${arabic ? 'ar' : 'en'})`, async ({
    page,
    browser,
  }) => {
    const company = await venue(page)
    if (arabic) await page.addInitScript(() => localStorage.setItem('mf.lang', 'ar'))
    await page.goto('/settings/public-page')
    const name = `our-place-${Date.now()}-${arabic ? 'ar' : 'en'}`
    await page.getByRole('textbox', { name: arabic ? 'الاسم في العنوان' : 'Name in the address' }).fill(name)
    await page.getByLabel(arabic ? 'رقم واتساب' : 'WhatsApp number').fill('0501234567')
    await page.getByLabel(words.publish).click()
    await page.getByRole('button', { name: words.contactUp }).click()
    await page.getByRole('button', { name: words.save }).click()
    await expect(page.getByText(`/v/${name}?from=instagram`)).toBeVisible()
    await expectGoodPage(page)
    await look(page, `page-settings-${arabic ? 'ar' : 'en'}`)

    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      locale: arabic ? 'ar-AE' : 'en-AE',
    })
    const guest = await context.newPage()
    await guest.goto(`/v/${name}?from=instagram`)
    // The link shows the venue's name where it is shared.
    const shared = await (await page.request.get(`/v/${name}?from=instagram`)).text()
    expect(shared).toContain('<meta property="og:title" content="Palm Kitchen · Marina" />')
    const dineIn = guest.getByRole('link', { name: words.dineIn })
    await expect(dineIn).toBeVisible()
    // Delivery is not offered by this venue, so the page does not mention it.
    await expect(guest.locator('a[href*="way=delivery"]')).toHaveCount(0)
    await expect(guest.getByRole('link', { name: words.chat })).toHaveAttribute(
      'href',
      'https://wa.me/971501234567',
    )
    await expectGoodPage(guest)
    await look(guest, `page-guest-${arabic ? 'ar' : 'en'}`)
    await guest.getByRole('link', { name: words.pickup }).click()
    await expect(guest).toHaveURL(new RegExp(`/order/${company.branchId}\\?way=pickup`))
    await guest.goBack()
    await expect(guest.getByRole('region', { name: words.hours })).toContainText('12:00')
    await guest.getByRole('link', { name: words.dineIn }).click()
    await expect(guest).toHaveURL(new RegExp(`/book/${company.branchId}`))

    await expect
      .poll(async () => {
        const view = await api(page.request, publicPageApi.settings, {
          params: { branchId: company.branchId },
        })
        return view.sources.find((s) => s.source === 'instagram')?.choices
      })
      .toBe(2)
    // A booking made after arriving from Instagram counts for that link.
    const open = await api(page.request, reservationsApi.venue, { params: { branchId: company.branchId } })
    await guest.goto(`/book/${company.branchId}?date=${open.lastDate}&time=20:00`)
    await guest.getByRole('textbox', { name: words.bookName }).fill('Noor')
    await guest.getByRole('textbox', { name: words.bookPhone }).fill('0501112223')
    await guest.getByRole('button', { name: words.bookIt }).click()
    await expect
      .poll(async () => {
        const view = await api(page.request, publicPageApi.settings, {
          params: { branchId: company.branchId },
        })
        return view.sources.find((s) => s.source === 'instagram')?.bookings
      })
      .toBe(1)

    // A booking made in this browser is listed with its own page. Somebody else's browser lists nothing.
    const day = open.lastDate
    const times = await api(page.request, reservationsApi.onlineTimes, {
      params: { branchId: company.branchId },
      query: { date: day, partySize: 2 },
    })
    const booked = await api(page.request, reservationsApi.onlineBook, {
      params: { branchId: company.branchId },
      body: {
        date: day,
        time: times[0]?.time ?? '',
        partySize: 2,
        name: 'Mona',
        phone: '0507654321',
        language: 'en',
        requestKey: crypto.randomUUID(),
      },
    })
    await guest.evaluate(() => localStorage.clear())
    await guest.goto(`/v/${name}`)
    await expect(guest.getByRole('region', { name: words.yours })).toHaveCount(0)
    await guest.evaluate(
      ([branchId, manageToken]) =>
        localStorage.setItem('mf.guest.bookings', JSON.stringify([{ branchId, manageToken }])),
      [company.branchId, booked.token],
    )
    await guest.reload()
    await expect(guest.getByRole('region', { name: words.yours }).getByRole('link')).toHaveAttribute(
      'href',
      `/book/manage/${booked.token}`,
    )
    await expectGoodPage(guest)

    // Signing in with the code shows that booking on the guest's own page, from any phone.
    await guest.evaluate(() => localStorage.removeItem('mf.guest.bookings'))
    await guest.getByRole('link', { name: words.account }).click()
    await guest.getByLabel(words.name).fill('Mona')
    await guest.getByRole('textbox', { name: words.mobile }).fill('0507654321')
    const sent = guest.waitForResponse((r) => r.url().endsWith('/code') && r.ok())
    await guest.getByRole('button', { name: words.sendCode }).click()
    const { testCode } = await (await sent).json()
    await guest.getByRole('textbox', { name: words.code }).fill(testCode)
    await guest.getByRole('button', { name: words.signIn, exact: true }).click()
    await expect(guest.locator(`a[href="/book/manage/${booked.token}"]`)).toBeVisible()
    await expectGoodPage(guest)
    await look(guest, `page-account-${arabic ? 'ar' : 'en'}`)
    await guest.getByRole('button', { name: words.peanuts }).click()
    await guest.getByRole('checkbox').check()
    await guest.getByRole('button', { name: words.saveAllergies }).click()
    await expect(guest.getByRole('status')).toBeVisible()
    await expectGoodPage(guest)
    // Signed in, the shop already knows the allergy.
    await guest.goto(`/order/${company.branchId}`)
    await expect(guest.getByRole('button', { name: words.told })).toBeVisible()
    await guest.goto(`/me/${name}`)
    const file = guest.waitForEvent('download')
    await guest.getByRole('button', { name: words.download }).click()
    expect((await file).suggestedFilename()).toBe('my-data.json')
    await guest.getByRole('button', { name: words.signOut, exact: true }).click()
    await expect(guest.getByRole('button', { name: words.sendCode })).toBeVisible()
    await context.close()
  })
}
