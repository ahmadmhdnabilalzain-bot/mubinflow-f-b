import { describe, expect, it } from 'vitest'
import catalog from './locales/catalog/ar.json' with { type: 'json' }
import guestsAr from './locales/guests/ar.json' with { type: 'json' }
import guests from './locales/guests/en.json' with { type: 'json' }
import identityAr from './locales/identity/ar.json' with { type: 'json' }
import identity from './locales/identity/en.json' with { type: 'json' }
import nightsAr from './locales/nightlife/ar.json' with { type: 'json' }
import nights from './locales/nightlife/en.json' with { type: 'json' }

// Texts the audits caught saying what the product does not do.

describe('what the screens promise', () => {
  it('does not say campaigns cannot be sent, since WhatsApp and SMS ones are', () => {
    expect(guests['marketing.sending_note']).not.toContain('comes later')
    expect(guestsAr['marketing.sending_note']).not.toContain('لاحقاً')
  })

  it('names no alcohol report, since there is none', () => {
    expect(identity.alcohol_hint).not.toContain('report')
    expect(identityAr.alcohol_hint).not.toContain('تقارير')
  })

  it('gives its Arabic examples in Arabic', () => {
    expect(catalog['offers.example']).toMatch(/[\u0600-\u06FF]/)
  })

  it('names the money of a notice as the server sends it, or the place for it stays empty', () => {
    for (const texts of [nights, nightsAr]) {
      expect(texts['notice.take_by_hand']).toContain('{amountFils}')
      expect(texts['notice.release_by_hand']).toContain('{amountFils}')
    }
  })
})
