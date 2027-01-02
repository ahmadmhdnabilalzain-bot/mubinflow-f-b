import { identityApi, ledgerApi } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const WORDS = {
  en: {
    email: 'Email',
    password: 'Password',
    enter: 'Sign in',
    journal: 'Journal',
    reverse: 'Reverse this entry',
    ask: 'Ask about this entry',
    send: 'Send the question',
    sent: 'Question sent',
    questions: 'Questions',
    answer: 'Your answer',
    reply: 'Answer',
    exports: 'Export',
    download: 'Download file',
  },
  ar: {
    email: 'البريد الإلكتروني',
    password: 'كلمة المرور',
    enter: 'دخول',
    journal: 'دفتر اليومية',
    reverse: 'عكس القيد',
    ask: 'اسأل عن هذا القيد',
    send: 'إرسال السؤال',
    sent: 'أُرسل السؤال',
    questions: 'الأسئلة',
    answer: 'إجابتك',
    reply: 'الرد',
    exports: 'تصدير',
    download: 'تنزيل الملف',
  },
}

for (const lang of ['en', 'ar'] as const) {
  test(`an outside accountant reads, downloads and asks, and the owner answers (${lang})`, async ({
    page,
    browser,
  }) => {
    const w = WORDS[lang]
    await signUp(page)
    const accounts = await api(page.request, ledgerApi.accounts)
    const account = (code: string) => accounts.find((a) => a.code === code)?.id ?? ''
    await api(page.request, ledgerApi.postJournal, {
      body: {
        date: localDate(new Date()),
        branchId: null,
        note: 'Paid the sign maker',
        lines: [
          { accountId: account('6130'), debitFils: 5_000, creditFils: 0 },
          { accountId: account('1010'), debitFils: 0, creditFils: 5_000 },
        ],
      },
    })
    const email = `noor-${lang}-${Date.now()}@example.com`
    await api(page.request, identityApi.createUser, {
      body: {
        name: 'Noor',
        email,
        password: 'correct horse battery',
        roles: [{ branchId: null, builtinRole: 'outside_accountant', roleId: null }],
      },
    })

    const theirs = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
    if (lang === 'ar') {
      await useArabic(page)
      await useArabic(theirs)
    }
    await theirs.goto('/login')
    await theirs.getByLabel(w.email).fill(email)
    await theirs.getByLabel(w.password, { exact: true }).fill('correct horse battery')
    await theirs.getByRole('button', { name: w.enter }).click()
    await expect(theirs).not.toHaveURL(/login/)
    await theirs.goto('/money/accounts')
    await theirs.getByRole('tab', { name: w.journal }).click()
    await theirs.getByRole('row', { name: /Paid the sign maker/ }).click()
    const entry = theirs.getByRole('dialog')
    await expect(entry.getByRole('button', { name: w.reverse })).toHaveCount(0)
    await entry.getByLabel(w.ask).fill('Is there an invoice?')
    await entry.getByRole('button', { name: w.send }).click()
    await expect(theirs.getByText(w.sent).first()).toBeVisible()

    await page.goto('/money/accounts')
    await page.getByRole('tab', { name: w.questions }).click()
    await page.getByLabel(w.answer).fill('Yes, attached.')
    await page.getByRole('button', { name: w.reply, exact: true }).click()
    await expect(page.getByText('Yes, attached.')).toBeVisible()
    await expectGoodPage(page)

    await theirs.goto('/money/accounts')
    await theirs.getByRole('tab', { name: w.questions }).click()
    await expect(theirs.getByText('Yes, attached.')).toBeVisible()
    await expect(theirs.getByLabel(w.answer)).toHaveCount(0)
    await expectGoodPage(theirs)
    await theirs.getByRole('tab', { name: w.exports }).click()
    const download = theirs.waitForEvent('download')
    await theirs.getByRole('button', { name: w.download }).click()
    expect((await download).suggestedFilename()).toMatch(/\.csv$/)
    await theirs.context().close()
  })
}
