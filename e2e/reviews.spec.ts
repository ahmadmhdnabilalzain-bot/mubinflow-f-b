import { guestsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const WORDS = {
  en: { reply: 'Your public answer', approve: 'Approve and publish', done: /Published, approved by/ },
  ar: { reply: 'ردكم العلني', approve: 'الموافقة والنشر', done: /نُشر الرد بموافقة/ },
}

for (const lang of ['en', 'ar'] as const) {
  test(`a public review is answered after a person approves (${lang})`, async ({ page }) => {
    const x = WORDS[lang]
    const owner = await signUp(page)
    await api(page.request, guestsApi.saveReviewAccount, {
      body: { provider: 'test' },
      branchId: owner.branchId,
    })
    await api(page.request, guestsApi.fetchReviews, { branchId: owner.branchId })
    if (lang === 'ar') await useArabic(page)
    await page.goto('/guests/feedback')
    const review = page.getByRole('listitem').filter({ hasText: 'Lovely evening' })
    await expect(review.getByLabel(x.reply)).toHaveValue(/Thank you/)
    await expectGoodPage(page)
    await review.getByRole('button', { name: x.approve }).click()
    // Answered, it leaves the list of what waits.
    await expect(review).toHaveCount(0)
    await page.getByRole('tab').nth(1).click()
    await expect(page.getByText(x.done)).toBeVisible()
  })
}
