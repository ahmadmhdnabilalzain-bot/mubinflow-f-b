import { companiesIn } from '../../../../platform/connectors/connector.ts'
import type { SmsCompany } from './gateway.ts'

export const smsCompanies = await companiesIn<SmsCompany>(new URL('./companies/', import.meta.url))

export const smsCompany = (id: string): SmsCompany | undefined => smsCompanies.find((c) => c.id === id)
