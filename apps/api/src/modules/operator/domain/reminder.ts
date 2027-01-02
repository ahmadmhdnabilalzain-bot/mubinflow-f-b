import { daysBetween } from '@mubinflow/core'
import type { Warning, WarningCode } from './account.ts'

/** What the owner of an account is reminded of by message, ahead of the day it happens. */
const REMINDED: Partial<Record<WarningCode, { en: string; ar: string }>> = {
  trial_ends: { en: 'Your free trial ends on {date}', ar: 'تنتهي فترتك التجريبية في {date}' },
  payment_due: { en: 'Your subscription invoice is due on {date}', ar: 'فاتورة اشتراكك مستحقة في {date}' },
  limited_soon: { en: 'Office work is on hold from {date}', ar: 'يتوقف العمل المكتبي ابتداءً من {date}' },
  selling_stops: { en: 'New orders stop from {date}', ar: 'تتوقف الطلبات الجديدة ابتداءً من {date}' },
  suspension: { en: 'Your account stops on {date}', ar: 'يتوقف حسابك في {date}' },
}

export type Stage = 'week' | 'day'

/** A week ahead, and again the day before. A server that was off still sends the one that is current. */
export function stageOf(warning: Warning, today: string): Stage | null {
  if (!REMINDED[warning.code]) return null
  const days = daysBetween(today, warning.on)
  if (days < 0 || days > 7) return null
  return days <= 1 ? 'day' : 'week'
}

export function reminderTitle(code: string, on: string, language: 'en' | 'ar'): string {
  const text = REMINDED[code as WarningCode]?.[language] ?? ''
  const date = new Intl.DateTimeFormat(language === 'ar' ? 'ar-AE' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${on}T00:00:00Z`))
  return text.replace('{date}', date)
}

export function reminderEmail(input: {
  title: string
  name: string
  company: string
  link: string
  language: 'en' | 'ar'
}): { subject: string; text: string } {
  const { title, name, company, link, language } = input
  return language === 'ar'
    ? {
        subject: `${title} (${company})`,
        text: `مرحباً ${name}،\n\n${title}، بخصوص حساب ${company}.\n\nالتفاصيل: ${link}\n`,
      }
    : {
        subject: `${title} (${company})`,
        text: `Dear ${name},\n\n${title}, for the account of ${company}.\n\nSee: ${link}\n`,
      }
}
