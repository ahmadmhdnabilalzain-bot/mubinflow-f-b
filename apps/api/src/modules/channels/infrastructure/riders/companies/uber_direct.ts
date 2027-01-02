import { partnerOnly } from '../shared.ts'

export default partnerOnly(
  'uber_direct',
  { en: 'Uber Direct', ar: 'Uber Direct' },
  {
    en: 'Whether Uber Direct serves the UAE could not be confirmed. Ask Uber before counting on it.',
    ar: 'لم يتأكد لنا أن Uber Direct يخدم الإمارات. اسألوا Uber قبل الاعتماد عليه.',
  },
  ['UAE availability not confirmed, 2027-01-02'],
)
