import { partnerOnly } from '../shared.ts'

export default partnerOnly(
  'lyve',
  { en: 'Lyve', ar: 'Lyve' },
  {
    en: 'Lyve publishes no booking interface. Book in their app.',
    ar: 'لا تنشر Lyve واجهة للحجز. احجزوا من تطبيقهم.',
  },
  ['No public interface found, 2027-01-02'],
)
