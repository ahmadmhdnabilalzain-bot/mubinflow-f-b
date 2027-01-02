import { companiesIn } from '../../../../platform/connectors/connector.ts'
import type { DeliveryCompany } from './company.ts'

export const deliveryCompanies = await companiesIn<DeliveryCompany>(new URL('./companies/', import.meta.url))

export const deliveryCompany = (id: string): DeliveryCompany | undefined =>
  deliveryCompanies.find((c) => c.id === id)
