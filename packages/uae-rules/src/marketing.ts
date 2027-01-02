import type { Dated } from './rule.ts'

export interface MarketingHoursRule extends Dated {
  channel: 'sms' | 'all'
  from: string
  to: string
}

/**
 * When marketing may reach people. docs/research/02, section 8 (P8, P9).
 * Cabinet Resolution 56/2024 counts marketing texts and social-media messages as telemarketing; whether its
 * hours apply to WhatsApp is unclear, so the narrower window is the default and the owner can widen it only
 * as far as the TDRA window.
 */
export const MARKETING_HOURS: Record<'outer' | 'standard', MarketingHoursRule> = {
  outer: {
    channel: 'sms',
    from: '07:00',
    to: '21:00',
    validFrom: '2019-01-01',
    source: 'TDRA unsolicited electronic communications rules (FAQ)',
    confidence: 'official',
  },
  standard: {
    channel: 'all',
    from: '09:00',
    to: '18:00',
    validFrom: '2024-08-27',
    source: 'Cabinet Resolution 56 of 2024 on telemarketing',
    confidence: 'unclear',
  },
}

/** Telephone marketing: when, and how often one person may be called. */
export const TELEPHONE_MARKETING = {
  from: '09:00',
  to: '18:00',
  perDay: 1,
  /** Unanswered calls in any seven days. */
  unansweredPerWeek: 2,
  validFrom: '2024-08-27',
  source: 'Cabinet Resolution 56 of 2024 on telemarketing (docs/research/02, P9)',
  confidence: 'official',
} as const
