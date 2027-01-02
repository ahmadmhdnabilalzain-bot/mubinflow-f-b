import type { Words } from '@mubinflow/contracts'
import { parseAed } from '@mubinflow/core'
import { field } from '../../../../platform/connectors/connector.ts'
import type { CourierCompany } from './company.ts'

/** What every courier needs to know about the venue, whoever they are. */
export const venueFields = [
  field('pickupName', 'Person the rider asks for', 'اسم من يسأل عنه السائق'),
  field('pickupPhone', 'Their phone', 'رقم هاتفه'),
  field('city', 'Emirate', 'الإمارة', {
    options: [
      ['Dubai', 'دبي'],
      ['Abu Dhabi', 'أبوظبي'],
      ['Sharjah', 'الشارقة'],
      ['Ajman', 'عجمان'],
      ['Ras Al Khaimah', 'رأس الخيمة'],
      ['Fujairah', 'الفجيرة'],
      ['Umm Al Quwain', 'أم القيوين'],
    ].map(([en = '', ar = '']) => ({ value: en, label: { en, ar } })),
  }),
  // They publish no price to ask for, so the figure is the one agreed with them.
  field('fee', 'Price per delivery in your contract (AED)', 'سعر التوصيلة في عقدكم (درهم)'),
]

export const agreedQuote = (values: Record<string, string>) => async () => ({
  feeFils: parseAed(values.fee ?? ''),
  etaMinutes: 30,
})

export const partnerOnly = (id: string, name: Words, note: Words, sources: string[]): CourierCompany => ({
  id,
  name,
  fields: [],
  abilities: [],
  confirmed: false,
  partnerOnly: true,
  note,
  sources,
})
