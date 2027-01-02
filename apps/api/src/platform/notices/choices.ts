import { NOTICE_KINDS, type NoticeChoice } from '@mubinflow/contracts'

/**
 * Reports somebody asked for by name and the day's summary go by email too, unless the person says no: they are read
 * later, not glanced at.
 */
const EMAILED_BY_DEFAULT = new Set([
  'insights.report_ready',
  'insights.summary',
  'insights.summary_missing',
  'insights.summary_profit',
])

/** An order a guest is waiting for and nobody answers also goes by message, unless the person says no. */
const MESSAGED_BY_DEFAULT = new Set(['channels.order_escalated'])

export const defaultChoice = (kind: string): NoticeChoice => ({
  kind,
  inApp: true,
  push: true,
  email: EMAILED_BY_DEFAULT.has(kind),
  whatsapp: MESSAGED_BY_DEFAULT.has(kind),
})

/** The words that may show on a locked screen. */
export const titleOf = (kind: string, language: 'en' | 'ar'): string =>
  NOTICE_KINDS[kind]?.[language] ??
  (language === 'ar' ? 'أمر يحتاج انتباهك' : 'Something needs your attention')
