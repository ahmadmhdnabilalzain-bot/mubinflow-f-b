import type { FrameLocator, Page } from '@playwright/test'

/** Taps a day on the booking calendar, turning to its month first. */
export async function pickDay(page: Page | FrameLocator, date: string) {
  const day = page.locator(`button[data-date="${date}"]`)
  await page.locator('button[data-date]').first().waitFor()
  if ((await day.count()) === 0) await page.getByRole('button', { name: 'Next month' }).click()
  await day.click()
}
