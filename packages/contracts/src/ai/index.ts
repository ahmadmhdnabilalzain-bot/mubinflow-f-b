import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Ok } from '../shared/fields.ts'

export const AiProviderName = z.enum(['anthropic', 'gemini', 'openai', 'fal'])

export const AiSettings = z.object({
  /** Which provider reads and translates. Null: switched off. */
  provider: z.enum(['anthropic', 'gemini', 'openai']).nullable(),
  /** Whose key pays: the seller's, or this company's own. */
  keySource: z.enum(['seller', 'own']),
  /** A model name for each provider. Left out, the seller's choice is used. */
  models: z.partialRecord(AiProviderName, z.string().trim().max(100)).default({}),
  /** No call is made once this month has cost this much. */
  monthlyLimitFils: z.int().min(0).max(100_000_000),
})
export type AiSettings = z.infer<typeof AiSettings>

export const AiState = z.object({
  settings: AiSettings,
  /** Providers the company has put its own key in for. The keys themselves are never sent back. */
  ownKeys: z.array(AiProviderName),
  /** Providers the seller has a key for. */
  sellerKeys: z.array(AiProviderName),
  /** Why no call could be made now. Null: ready. */
  problem: z.string().nullable(),
  model: z.string().nullable(),
  spentFils: z.number(),
  uses: z.array(z.object({ purpose: z.string(), calls: z.int(), costFils: z.number() })),
})
export type AiState = z.infer<typeof AiState>

export const aiApi = {
  state: endpoint({
    method: 'GET',
    path: '/ai',
    summary: 'Which model is used, what it cost this month and what is missing',
    access: 'ai.manage',
    wholeCompany: true,
    response: AiState,
  }),
  save: endpoint({
    method: 'PUT',
    path: '/ai',
    summary: 'Choose the provider, whose key pays, the models and the monthly limit',
    access: 'ai.manage',
    wholeCompany: true,
    only: 'cloud',
    body: AiSettings,
    response: Ok,
  }),
  saveKey: endpoint({
    method: 'PUT',
    path: '/ai/keys',
    summary: "Put in or take out the company's own key for a provider",
    access: 'ai.manage',
    wholeCompany: true,
    only: 'cloud',
    body: z.object({ provider: AiProviderName, apiKey: z.string().trim().max(300).nullable() }),
    response: Ok,
  }),
}
