import { partnerOnly } from '../shared.ts'

export default partnerOnly(
  'noon_send',
  { en: 'noon Send', ar: 'noon Send' },
  {
    en: 'noon publishes no booking interface. Book in their app.',
    ar: 'لا تنشر نون واجهة للحجز. احجزوا من تطبيقهم.',
  },
  ['No public interface found, 2027-01-02'],
)
