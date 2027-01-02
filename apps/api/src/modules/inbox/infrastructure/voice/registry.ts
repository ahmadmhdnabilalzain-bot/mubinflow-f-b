import { companiesIn } from '../../../../platform/connectors/connector.ts'
import type { VoiceCompany } from './service.ts'

export const voiceCompanies = await companiesIn<VoiceCompany>(new URL('./services/', import.meta.url))

export const voiceCompany = (id: string): VoiceCompany | undefined => voiceCompanies.find((c) => c.id === id)
