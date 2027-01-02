import { PrivacySettings } from '@mubinflow/contracts'
import type { Ctx } from './context.ts'

/** The company's retention periods. Each module that holds personal data keeps to them for its own records. */
export const PRIVACY_SETTINGS = 'privacy.settings'

export const privacySettings = (ctx: Ctx): Promise<PrivacySettings> =>
  ctx.setting(PRIVACY_SETTINGS, PrivacySettings, PrivacySettings.parse({}))

/** The moment before which something kept for so many months is due to go. */
export function cutoff(now: Date, months: number): Date {
  const at = new Date(now)
  at.setUTCMonth(at.getUTCMonth() - months)
  return at
}

/** How long after a meal an allergy told for it alone is still there, for a complaint that comes the next day. */
export const AFTER_VISIT_DAYS = 2

export const daysAgo = (now: Date, days: number): Date => new Date(now.getTime() - days * 86_400_000)
