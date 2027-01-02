import { companiesIn } from '../connectors/connector.ts'
import type { EmailCompany } from './company.ts'

export const emailCompanies = await companiesIn<EmailCompany>(new URL('./companies/', import.meta.url))

export const emailCompany = (id: string): EmailCompany | undefined => emailCompanies.find((c) => c.id === id)
