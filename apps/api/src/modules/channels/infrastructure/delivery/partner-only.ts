import type { Words } from '@mubinflow/contracts'
import type { DeliveryCompany } from './company.ts'

/** A company whose interface is not ours to build against: listed, so the owner knows where they stand. */
export const partnerOnly = (id: string, name: Words, note: Words, sources: string[]): DeliveryCompany => ({
  id,
  name,
  fields: [],
  abilities: [],
  confirmed: false,
  partnerOnly: true,
  note,
  sources,
})
