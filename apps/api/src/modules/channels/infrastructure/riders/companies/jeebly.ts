import { partnerOnly } from '../shared.ts'

export default partnerOnly(
  'jeebly',
  { en: 'Jeebly', ar: 'جيبلي' },
  {
    en: 'Jeebly gives its booking interface to partners only. Book in their app, or ask them whether Carriyo covers you.',
    ar: 'تتيح جيبلي واجهة الحجز للشركاء فقط. احجزوا من تطبيقهم، أو اسألوهم إن كان Carriyo يشملكم.',
  },
  ['Only a webhook with X-API-KEY is published; no booking interface found, 2027-01-02'],
)
