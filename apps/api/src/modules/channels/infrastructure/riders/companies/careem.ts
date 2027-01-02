import { partnerOnly } from '../shared.ts'

export default partnerOnly(
  'careem',
  { en: 'Careem delivery', ar: 'توصيل كريم' },
  {
    en: 'Careem publishes no booking interface for restaurants. Ask them whether you can book through Carriyo.',
    ar: 'لا تنشر كريم واجهة حجز للمطاعم. اسألوهم إن كان بالإمكان الحجز عبر Carriyo.',
  },
  ['No public interface found, 2027-01-02'],
)
