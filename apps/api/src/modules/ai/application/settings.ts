import type { AiSettings, AiState } from '@mubinflow/contracts'
import {
  aiProblem,
  aiSettings,
  ownKeyProviders,
  saveAiSettings,
  saveOwnKey,
  sellerKeyProviders,
  spentThisMonth,
} from '../../../platform/ai/account.ts'
import type { AiProvider } from '../../../platform/ai/types.ts'
import type { Ctx } from '../../../platform/context.ts'

export async function aiState(ctx: Ctx): Promise<AiState> {
  const settings = await aiSettings(ctx)
  const spent = await spentThisMonth(ctx)
  const provider = settings.provider
  return {
    settings,
    ownKeys: await ownKeyProviders(ctx),
    sellerKeys: sellerKeyProviders(ctx),
    problem: await aiProblem(ctx),
    model: provider ? settings.models[provider] || ctx.services.config.ai.models[provider] || null : null,
    spentFils: spent.totalFils,
    uses: spent.uses,
  }
}

export async function save(ctx: Ctx, input: AiSettings) {
  await saveAiSettings(ctx, input)
  await ctx.live('ai', { branchId: null })
  return { ok: true as const }
}

export async function saveKey(ctx: Ctx, provider: AiProvider, apiKey: string | null) {
  await saveOwnKey(ctx, provider, apiKey)
  await ctx.live('ai', { branchId: null })
  return { ok: true as const }
}
