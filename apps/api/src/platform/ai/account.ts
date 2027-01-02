/**
 * Whose key, which model, how much it may still cost, and what it did cost. The one place for this: pictures as
 * well as text ask here before a call and report here after it.
 */
import { localDate, newId } from '@mubinflow/core'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Config } from '../config.ts'
import type { Ctx } from '../context.ts'
import { conflict, invalid } from '../errors.ts'
import type { AiProvider, AiUsage } from './types.ts'
import { AI_PROVIDERS } from './types.ts'

const KEY = 'ai.settings'
const DEFAULT_LIMIT_FILS = 5_000
/** Dirhams for a dollar. Fixed by the central bank. */
const AED_PER_USD = 3.6725
const MICRO_PER_FILS = 10_000
/** A hold nobody released, because the server stopped in the middle, no longer counts after this. */
const HOLD_MS = 30 * 60_000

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

/** The seller's own ceiling holds for the seller's key, whatever a company writes in its settings. */
function ceilingFils(ctx: Ctx, settings: StoredAiSettings): number {
  // A seller who set no ceiling still pays for the calls: then it is the usual limit.
  return settings.keySource === 'seller'
    ? Math.min(ctx.services.config.ai.sellerLimitFils ?? DEFAULT_LIMIT_FILS, settings.monthlyLimitFils)
    : settings.monthlyLimitFils
}

const holds = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('platform.aiHold')
    .where('month', '=', month(ctx))
    .where('at', '>', new Date(ctx.now.getTime() - HOLD_MS).toISOString())

/** What is spent and what is set aside for work under way. */
async function takenFils(ctx: Ctx): Promise<number> {
  const held = await holds(ctx)
    .select((eb) => eb.fn.sum<string>('micro').as('micro'))
    .executeTakeFirst()
  return (await spentThisMonth(ctx)).totalFils + Number(held?.micro ?? 0) / MICRO_PER_FILS
}

/** The key for a provider: the company's own or the seller's, as the company chose. */
async function keyFor(ctx: Ctx, settings: StoredAiSettings, provider: AiProvider) {
  if (settings.keySource === 'seller') return ctx.services.config.ai.keys[provider]
  const row = await keyRows(ctx).where('provider', '=', provider).executeTakeFirst()
  return row ? (await ctx.unseal([row.sealedKey]))[0] : undefined
}

async function resolve(ctx: Ctx, wanted?: AiProvider): Promise<{ grant: AiGrant } | { problem: AiProblem }> {
  const settings = await aiSettings(ctx)
  const provider = wanted ?? settings.provider
  if (!provider) return { problem: 'ai_off' }
  const { ai } = ctx.services.config
  const apiKey = await keyFor(ctx, settings, provider)
  if (!apiKey) return { problem: 'ai_no_key' }
  const model = settings.models[provider] || ai.models[provider]
  if (!model) return { problem: 'ai_no_model' }
  if (!ai.prices[model]) return { problem: 'ai_no_price' }
  if ((await takenFils(ctx)) >= ceilingFils(ctx, settings)) return { problem: 'ai_limit_reached' }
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

/** Providers that make pictures. */
export type ImageProvider = Extract<AiProvider, 'fal' | 'gemini' | 'openai'>

const imageModel = (ctx: Ctx, settings: StoredAiSettings, provider: ImageProvider) =>
  ctx.services.config.ai.imageModels[provider] ??
  // fal only makes pictures, so its one model is the picture model.
  (provider === 'fal' ? settings.models.fal || ctx.services.config.ai.models.fal : undefined)

async function forImages(ctx: Ctx, provider: ImageProvider) {
  const settings = await aiSettings(ctx)
  const apiKey = await keyFor(ctx, settings, provider)
  if (!apiKey) return { problem: 'ai_no_key' as const, settings }
  const model = imageModel(ctx, settings, provider)
  if (!model) return { problem: 'ai_no_model' as const, settings }
  const price = ctx.services.config.ai.prices[model]?.image
  if (price === undefined) return { problem: 'ai_no_price' as const, settings }
  const micro = Math.round(price * AED_PER_USD * 1_000_000)
  const grant: AiGrant = { provider, model, apiKey, keySource: settings.keySource }
  return { grant, micro, settings }
}

/** What pictures would cost and what is left, for the screen to say before anything is spent. */
export async function imageQuote(ctx: Ctx, provider: ImageProvider) {
  const found = await forImages(ctx, provider)
  const limitFils = ceilingFils(ctx, found.settings)
  const usedFils = await takenFils(ctx)
  const ready = 'grant' in found && found.grant ? found : null
  return {
    problem: ready ? null : (found.problem ?? null),
    model: ready?.grant.model ?? null,
    keySource: found.settings.keySource,
    pricePerImageFils: ready ? ready.micro / MICRO_PER_FILS : null,
    usedFils,
    limitFils,
    leftFils: Math.max(0, limitFils - usedFils),
  }
}

/**
 * Before a batch of pictures: refuses the whole batch when it would pass the month's limit, and otherwise sets its
 * cost aside. Give the hold to recordUse for each picture that came back, and release it when the batch is over.
 */
export async function reserveImages(ctx: Ctx, provider: ImageProvider, count: number) {
  await ctx.lock('ai.limit')
  const found = await forImages(ctx, provider)
  if (!('grant' in found) || !found.grant) throw invalid(found.problem, PROBLEMS[found.problem])
  const micro = found.micro * count
  if ((await takenFils(ctx)) + micro / MICRO_PER_FILS > ceilingFils(ctx, found.settings)) {
    throw conflict('ai_limit_reached', PROBLEMS.ai_limit_reached)
  }
  const holdId = ctx.newId()
  await ctx.tx
    .insertInto('platform.aiHold')
    .values({
      id: holdId,
      companyId: ctx.companyId,
      month: month(ctx),
      at: ctx.now.toISOString(),
      micro,
    })
    .execute()
  return { grant: found.grant, holdId }
}

/** What was set aside and not used is free again. */
export async function releaseHold(ctx: Ctx, holdId: string) {
  await ctx.tx.deleteFrom('platform.aiHold').where('id', '=', holdId).execute()
}

/**
 * The seller's key and picture model outside any company, for the seller's own scripts such as filling the shared
 * dish library. No limit applies and nothing is written down.
 */
export function sellerImageGrant(ai: Config['ai'], provider: ImageProvider): AiGrant | null {
  const apiKey = ai.keys[provider]
  const model = ai.imageModels[provider] ?? (provider === 'fal' ? ai.models.fal : undefined)
  return apiKey && model ? { provider, model, apiKey, keySource: 'seller' } : null
}

/**
 * Writes down what a call cost, whether or not its answer was of any use. For pictures, count only those that came
 * back, and name the hold so that it shrinks by as much.
 */
export async function recordUse(ctx: Ctx, grant: AiGrant, purpose: string, usage: AiUsage, holdId?: string) {
  const price = ctx.services.config.ai.prices[grant.model]
  const usd =
    (usage.inputTokens * (price?.input ?? 0) + usage.outputTokens * (price?.output ?? 0)) / 1_000_000 +
    (usage.images ?? 0) * (price?.image ?? 0)
  const costMicro = Math.round(usd * AED_PER_USD * 1_000_000)
  if (holdId) {
    await ctx.tx
      .updateTable('platform.aiHold')
      .set({ micro: sql<number>`greatest(0, micro - ${costMicro})` })
      .where('id', '=', holdId)
      .execute()
  }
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
      costMicro,
    })
    .execute()
}
