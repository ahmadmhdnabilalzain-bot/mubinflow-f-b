import { insightsApi } from '@mubinflow/contracts'
import { api, expect, expectGoodPage, signUp, test, useArabic } from './support/fixtures.ts'

const WORDS = {
  en: { button: 'Take back: Camera addresses', done: 'taken back by' },
  ar: { button: 'التراجع عن: عناوين الكاميرات', done: 'تراجع عنه' },
}

for (const lang of ['en', 'ar'] as const) {
  test(`a changed setting is taken back with one press (${lang})`, async ({ page }) => {
    const x = WORDS[lang]
    const owner = await signUp(page)
    await api(page.request, insightsApi.saveCameraSettings, {
      body: {
        cameras: [{ name: 'Till', pattern: 'http://nvr.local/p?from=[start]' }],
        minutesBefore: 2,
        minutesAfter: 3,
      },
      branchId: owner.branchId,
    })
    if (lang === 'ar') await useArabic(page)
    await page.goto('/settings/activity')
    await expectGoodPage(page)
    await page.getByRole('button', { name: x.button }).click()
    await expect(page.getByRole('button', { name: x.button })).toHaveCount(0)
    await expect(page.getByText(x.done).first()).toBeVisible()
    const now = await api(page.request, insightsApi.cameraSettings, { branchId: owner.branchId })
    expect(now.cameras).toEqual([])
  })
}
