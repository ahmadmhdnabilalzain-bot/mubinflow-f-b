import { NOTICE_KINDS, type NoticeChoice } from '@mubinflow/contracts'

/**
 * Reports somebody asked for by name and the day's summary go by email too, unless the person says no: they are read
 * later, not glanced at.
 */
const EMAILED_BY_DEFAULT = new Set(['insights.report_ready', 'insights.summary', 'insights.summary_profit'])

export const defaultChoice = (kind: string): NoticeChoice => ({
  kind,
  inApp: true,
  push: true,
  email: EMAILED_BY_DEFAULT.has(kind),
  whatsapp: false,
})

/** The words that may show on a locked screen. */
export const titleOf = (kind: string, language: 'en' | 'ar'): string =>
  NOTICE_KINDS[kind]?.[language] ??
  (language === 'ar' ? 'أمر يحتاج انتباهك' : 'Something needs your attention')
