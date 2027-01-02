import { companiesIn } from '../../../../platform/connectors/connector.ts'
import type { ReviewCompany } from './site.ts'

export const reviewCompanies = await companiesIn<ReviewCompany>(new URL('./companies/', import.meta.url))

export const reviewCompany = (id: string): ReviewCompany | undefined =>
  reviewCompanies.find((c) => c.id === id)
