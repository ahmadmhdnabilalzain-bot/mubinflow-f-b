/**
 * Whose key, which model, how much it may still cost, and what it did cost. The one place for this: pictures as
 * well as text ask here before a call and report here after it.
 */
import { localDate, newId } from '@mubinflow/core'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../context.ts'
import { conflict, invalid } from '../errors.ts'
import type { AiProvider, AiUsage } from './types.ts'
import { AI_PROVIDERS } from './types.ts'

const KEY = 'ai.settings'
const DEFAULT_LIMIT_FILS = 5_000
/** Dirhams for a dollar. Fixed by the central bank. */
const AED_PER_USD = 3.6725
const MICRO_PER_FILS = 10_000

export const StoredAiSettings = z.object({
  provider: z.enum(['anthropic', 'gemini', 'openai']).nullable(),
  keySource: z.enum(['seller', 'own']),
  models: z.partialRecord(z.enum(AI_PROVIDERS), z.string()),
  monthlyLimitFils: z.number(),
})
export type StoredAiSettings = z.infer<typeof StoredAiSettings>

export const aiSettings = (ctx: Ctx) =>
  ctx.setting(KEY, StoredAiSettings, {
    provider: null,
    keySource: 'seller',
    models: {},
    monthlyLimitFils: DEFAULT_LIMIT_FILS,
  })

export async function saveAiSettings(ctx: Ctx, input: StoredAiSettings) {
  await ctx.saveSetting(KEY, input, null)
  await ctx.audit('ai.settings_saved', { details: { ...input, models: { ...input.models } } })
}

const keyRows = (ctx: Ctx) => ctx.tx.selectFrom('platform.aiKey').select(['provider', 'sealedKey'])

export async function ownKeyProviders(ctx: Ctx): Promise<AiProvider[]> {
  return (await keyRows(ctx).execute()).map((r) => r.provider as AiProvider)
}

export const sellerKeyProviders = (ctx: Ctx): AiProvider[] =>
  AI_PROVIDERS.filter((p) => ctx.services.config.ai.keys[p])

export async function saveOwnKey(ctx: Ctx, provider: AiProvider, apiKey: string | null) {
  await ctx.lock(`ai.key:${provider}`)
  if (!apiKey) await ctx.tx.deleteFrom('platform.aiKey').where('provider', '=', provider).execute()
  else {
    const sealedKey = await ctx.seal(apiKey)
    await ctx.tx
      .insertInto('platform.aiKey')
      .values({
        id: sql<string>`platform.stable_id('platform.ai_key', ${ctx.companyId}::text, ${provider}::text)`,
        companyId: ctx.companyId,
        provider,
        sealedKey,
      })
      .onConflict((c) => c.columns(['companyId', 'provider']).doUpdateSet({ sealedKey }))
      .execute()
  }
  await ctx.audit(apiKey ? 'ai.key_saved' : 'ai.key_removed', { details: { provider } })
}

const month = (ctx: Ctx) => localDate(ctx.now).slice(0, 7)

export async function spentThisMonth(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('platform.aiUse')
    .select((eb) => [
      'purpose',
      eb.fn.countAll<string>().as('calls'),
      eb.fn.sum<string>('costMicro').as('micro'),
    ])
    .where('month', '=', month(ctx))
    .groupBy('purpose')
    .execute()
  const uses = rows.map((r) => ({
    purpose: r.purpose,
    calls: Number(r.calls),
    costFils: Number(r.micro) / MICRO_PER_FILS,
  }))
  return { uses, totalFils: uses.reduce((s, u) => s + u.costFils, 0) }
}

/** Everything a call needs. Never stored, never logged. */
export interface AiGrant {
  provider: AiProvider
  model: string
  apiKey: string
  keySource: 'seller' | 'own'
}

const PROBLEMS = {
  ai_off: 'No language model is switched on',
  ai_no_key: 'There is no key for this provider',
  ai_no_model: 'No model is chosen for this provider',
  ai_no_price: 'The price of this model is not set, so its cost could not be counted',
  ai_limit_reached: 'This month’s limit for the models has been reached',
} as const
export type AiProblem = keyof typeof PROBLEMS

async function resolve(ctx: Ctx, wanted?: AiProvider): Promise<{ grant: AiGrant } | { problem: AiProblem }> {
  const settings = await aiSettings(ctx)
  const provider = wanted ?? settings.provider
  if (!provider) return { problem: 'ai_off' }
  const { ai } = ctx.services.config
  let apiKey = ai.keys[provider]
  if (settings.keySource === 'own') {
    const row = await keyRows(ctx).where('provider', '=', provider).executeTakeFirst()
    apiKey = row ? (await ctx.unseal([row.sealedKey]))[0] : undefined
  }
  if (!apiKey) return { problem: 'ai_no_key' }
  const model = settings.models[provider] || ai.models[provider]
  if (!model) return { problem: 'ai_no_model' }
  if (!ai.prices[model]) return { problem: 'ai_no_price' }
  // The seller's own ceiling holds for the seller's key, whatever a company writes in its settings.
  const ceiling =
    settings.keySource === 'seller' && ai.sellerLimitFils !== null
      ? Math.min(ai.sellerLimitFils, settings.monthlyLimitFils)
      : settings.monthlyLimitFils
  if ((await spentThisMonth(ctx)).totalFils >= ceiling) return { problem: 'ai_limit_reached' }
  return { grant: { provider, model, apiKey, keySource: settings.keySource } }
}

/** Why a call could not be made now. Null: it could. */
export async function aiProblem(ctx: Ctx, provider?: AiProvider): Promise<AiProblem | null> {
  const found = await resolve(ctx, provider)
  return 'problem' in found ? found.problem : null
}

/** The key and model for one call, or the reason there is none. */
export async function grantFor(ctx: Ctx, provider?: AiProvider): Promise<AiGrant> {
  const found = await resolve(ctx, provider)
  if ('grant' in found) return found.grant
  const fail = found.problem === 'ai_limit_reached' ? conflict : invalid
  throw fail(found.problem, PROBLEMS[found.problem])
}

/** Writes down what a call cost, whether or not its answer was of any use. */
export async function recordUse(ctx: Ctx, grant: AiGrant, purpose: string, usage: AiUsage) {
  const price = ctx.services.config.ai.prices[grant.model]
  const usd =
    (usage.inputTokens * (price?.input ?? 0) + usage.outputTokens * (price?.output ?? 0)) / 1_000_000 +
    (usage.images ?? 0) * (price?.image ?? 0)
  await ctx.tx
    .insertInto('platform.aiUse')
    .values({
      id: newId(ctx.now.getTime()),
      companyId: ctx.companyId,
      at: ctx.now.toISOString(),
      month: month(ctx),
      purpose,
      provider: grant.provider,
      model: grant.model,
      keySource: grant.keySource,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      images: usage.images ?? 0,
      costMicro: Math.round(usd * AED_PER_USD * 1_000_000),
    })
    .execute()
}
