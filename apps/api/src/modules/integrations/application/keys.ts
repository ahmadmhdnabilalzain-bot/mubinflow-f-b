import type { ApiKey, ApiKeyInput, ApiScope } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken } from '../../../platform/crypto.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { hintOf, newApiKey } from '../domain/signing.ts'

const MOST_KEYS = 50

export async function listKeys(ctx: Ctx): Promise<ApiKey[]> {
  const rows = await ctx.tx.selectFrom('integrations.apiKey').selectAll().orderBy('madeAt', 'desc').execute()
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    branchId: r.branchId,
    hint: r.hint,
    scopes: r.scopes as ApiScope[],
    sandbox: r.sandbox,
    expiresAt: r.expiresAt,
    lastUsedAt: r.lastUsedAt,
    revokedAt: r.revokedAt,
    createdAt: r.madeAt,
    createdBy: r.madeBy,
  }))
}

export async function createKey(ctx: Ctx, input: z.output<typeof ApiKeyInput>) {
  await getBranch(ctx, input.branchId)
  // A key that reads guests takes them out of the house, as an export does.
  if (input.scopes.includes('guests.read') && !input.sandbox) await ctx.requireEverywhere('guests.export')
  if (input.expiresAt && Date.parse(input.expiresAt) <= ctx.now.getTime()) {
    throw invalid('past_date', 'Choose a time that is still to come')
  }
  await ctx.lock('integrations.keys')
  const { n } = await ctx.tx
    .selectFrom('integrations.apiKey')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('revokedAt', 'is', null)
    .executeTakeFirstOrThrow()
  if (Number(n) >= MOST_KEYS) throw invalid('too_many_keys', 'Stop a key that is no longer used first')
  const id = ctx.newId()
  const key = newApiKey(input.sandbox)
  await ctx.tx
    .insertInto('integrations.apiKey')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: input.branchId,
      name: input.name,
      hint: hintOf(key),
      keyHash: hashToken(key),
      scopes: [...new Set(input.scopes)],
      sandbox: input.sandbox,
      expiresAt: input.expiresAt,
      lastUsedAt: null,
      revokedAt: null,
      madeAt: ctx.now.toISOString(),
      madeBy: ctx.actor.name,
      madeById: ctx.actor.kind === 'user' ? ctx.actor.id : null,
    })
    .execute()
  await ctx.audit('integrations.key_made', {
    entity: 'api_key',
    entityId: id,
    details: { name: input.name, scopes: input.scopes.join(', ') },
  })
  return { id, key }
}

export async function revokeKey(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .updateTable('integrations.apiKey')
    .set({ revokedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .where('revokedAt', 'is', null)
    .returning('name')
    .executeTakeFirst()
  if (!row) throw notFound('Key')
  await ctx.audit('integrations.key_stopped', {
    entity: 'api_key',
    entityId: id,
    details: { name: row.name },
  })
  return { ok: true as const }
}
