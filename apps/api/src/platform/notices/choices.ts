import { NOTICE_KINDS, type NoticeChoice } from '@mubinflow/contracts'

/** Scheduled reports were asked for by name, so they go by email too unless the person says no. */
const EMAILED_BY_DEFAULT = new Set(['insights.report_ready'])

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
