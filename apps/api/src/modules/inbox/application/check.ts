import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { callOutside } from '../../../platform/outside.ts'
import { META_API } from '../infrastructure/providers.ts'
import { accountsOf, missingFor } from './settings.ts'

export interface WhatsAppCheck {
  ok: boolean
  /** keys: Meta refused the token or the number. unreachable: no answer. nothing: there is nothing to ask. */
  problem: 'keys' | 'unreachable' | 'nothing' | null
  /** The texts Meta holds for this business account and what it said about each. */
  templates: { name: string; status: string }[]
}

const Templates = z.object({ data: z.array(z.object({ name: z.string(), status: z.string() })) })

/** Asks Meta for the venue's own number, and for its texts when the business account is named. Sends nothing. */
export async function checkWhatsApp(
  ctx: Ctx,
  branchId: string,
  businessAccountId: string | null,
  outside: typeof callOutside = callOutside,
): Promise<WhatsAppCheck> {
  const account = (await accountsOf(ctx, branchId)).find((a) => a.channel === 'whatsapp')
  const none = { templates: [] }
  if (!account || missingFor(ctx, account).length > 0) return { ok: false, problem: 'nothing', ...none }
  if (account.provider !== 'meta') return { ok: false, problem: 'nothing', ...none }
  const [token = ''] = await ctx.unseal(account.sealedAccessToken ? [account.sealedAccessToken] : [])
  const ask = (path: string) =>
    outside(`${META_API}/${path}`, { headers: { authorization: `Bearer ${token}` }, timeoutMs: 10_000 })
  try {
    const number = await ask(`${encodeURIComponent(account.phoneNumberId)}?fields=display_phone_number`)
    if (number.status !== 200) return { ok: false, problem: 'keys', ...none }
    if (!businessAccountId) return { ok: true, problem: null, ...none }
    const list = await ask(`${encodeURIComponent(businessAccountId)}/message_templates?fields=name,status`)
    if (list.status !== 200) return { ok: false, problem: 'keys', ...none }
    const parsed = Templates.safeParse(JSON.parse(list.body.toString()))
    return { ok: true, problem: null, templates: parsed.success ? parsed.data.data : [] }
  } catch {
    return { ok: false, problem: 'unreachable', ...none }
  }
}
