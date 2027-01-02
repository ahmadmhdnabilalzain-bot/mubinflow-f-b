import { companiesIn } from '../../../../platform/connectors/connector.ts'
import type { CourierCompany } from './company.ts'

export const courierCompanies = await companiesIn<CourierCompany>(new URL('./companies/', import.meta.url))

export const courierCompany = (id: string): CourierCompany | undefined =>
  courierCompanies.find((c) => c.id === id)
