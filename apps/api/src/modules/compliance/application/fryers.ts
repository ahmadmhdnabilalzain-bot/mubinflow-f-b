import type { Fryer, FryerRuleInput } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { friedDishes } from '../../catalog/index.ts'
import { basketsFried } from '../domain/oil.ts'

/** Every fryer in use: what went through its oil since the last change, and whether a change is due. */
export async function fryers(ctx: Ctx): Promise<Fryer[]> {
  const equipment = await ctx.tx
    .selectFrom('compliance.equipment')
    .select(['id', 'name'])
    .where('branchId', '=', ctx.branch)
    .where('kind', '=', 'fryer')
    .where('active', '=', true)
    .orderBy('name')
    .execute()
  if (equipment.length === 0) return []
  const ids = equipment.map((e) => e.id)
  const rules = await ctx.tx
    .selectFrom('compliance.fryerRule')
    .select(['equipmentId', 'changeAfterBaskets', 'portionsPerBasket'])
    .where('equipmentId', 'in', ids)
    .execute()
  const changes = await ctx.tx
    .selectFrom('compliance.oilChange')
    .select(['equipmentId', 'changedAt', 'byName'])
    .where('equipmentId', 'in', ids)
    .orderBy('changedAt', 'desc')
    .execute()
  const checks = await ctx.tx
    .selectFrom('compliance.safetyLog')
    .select(['equipmentId', 'recordedAt', 'result'])
    .where('branchId', '=', ctx.branch)
    .where('kind', '=', 'frying_oil')
    .where('equipmentId', 'in', ids)
    .orderBy('recordedAt', 'desc')
    .limit(50)
    .execute()
  const fried = await friedDishes(ctx)
  const result: Fryer[] = []
  for (const fryer of equipment) {
    const rule = rules.find((r) => r.equipmentId === fryer.id)
    const change = changes.find((c) => c.equipmentId === fryer.id)
    const check = checks.find((c) => c.equipmentId === fryer.id)
    let baskets: number | null = null
    if (change) {
      const row = fried.length
        ? await ctx.tx
            .selectFrom('compliance.sentLine')
            .select((eb) => eb.fn.sum<string>('qty').as('qty'))
            .where('branchId', '=', ctx.branch)
            .where('menuItemId', 'in', fried)
            .where('sentAt', '>', change.changedAt)
            .executeTakeFirstOrThrow()
        : null
      baskets = basketsFried(Number(row?.qty ?? 0), rule?.portionsPerBasket ?? 1, equipment.length)
    }
    result.push({
      equipmentId: fryer.id,
      name: fryer.name,
      changeAfterBaskets: rule?.changeAfterBaskets ?? null,
      portionsPerBasket: rule?.portionsPerBasket ?? 1,
      baskets,
      changedAt: change?.changedAt ?? null,
      changedBy: change?.byName ?? null,
      due: rule !== undefined && baskets !== null && baskets >= rule.changeAfterBaskets,
      checkedAt: check?.recordedAt ?? null,
      checkPassed: check ? check.result === 'ok' : null,
    })
  }
  return result
}

async function requireFryer(ctx: Ctx, equipmentId: string) {
  const found = await ctx.tx
    .selectFrom('compliance.equipment')
    .select('id')
    .where('id', '=', equipmentId)
    .where('branchId', '=', ctx.branch)
    .where('kind', '=', 'fryer')
    .executeTakeFirst()
  if (!found) throw notFound('Equipment')
}

export async function saveFryerRule(ctx: Ctx, equipmentId: string, input: FryerRuleInput): Promise<Fryer[]> {
  await requireFryer(ctx, equipmentId)
  const values = {
    changeAfterBaskets: input.changeAfterBaskets,
    portionsPerBasket: input.portionsPerBasket,
  }
  await ctx.tx
    .insertInto('compliance.fryerRule')
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId: ctx.branch, equipmentId, ...values })
    .onConflict((c) => c.column('equipmentId').doUpdateSet(values))
    .execute()
  await ctx.audit('compliance.fryer_rule_saved', {
    entity: 'equipment',
    entityId: equipmentId,
    details: values,
  })
  await ctx.live('compliance.checks')
  return fryers(ctx)
}

export async function oilChanged(ctx: Ctx, equipmentId: string): Promise<Fryer[]> {
  await requireFryer(ctx, equipmentId)
  await ctx.lock(`compliance.oil:${equipmentId}`)
  const last = await ctx.tx
    .selectFrom('compliance.oilChange')
    .select('changedAt')
    .where('equipmentId', '=', equipmentId)
    .orderBy('changedAt', 'desc')
    .limit(1)
    .executeTakeFirst()
  // Two taps, or a lost answer sent again, are one change.
  if (last && ctx.now.getTime() - Date.parse(last.changedAt) < 10 * 60_000) {
    throw invalid('oil_just_changed', 'This change was just written down')
  }
  await ctx.tx
    .insertInto('compliance.oilChange')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      equipmentId,
      changedAt: ctx.now.toISOString(),
      byName: ctx.actor.name,
    })
    .execute()
  await ctx.audit('compliance.oil_changed', { entity: 'equipment', entityId: equipmentId })
  await ctx.live('compliance.checks')
  return fryers(ctx)
}

/** Tells the manager once for each filling of oil that it has done its work. Called after dishes are sent. */
export async function warnOil(ctx: Ctx): Promise<void> {
  const limited = await ctx.tx
    .selectFrom('compliance.fryerRule')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .limit(1)
    .executeTakeFirst()
  if (!limited) return
  for (const fryer of await fryers(ctx)) {
    if (!fryer.due) continue
    await ctx.notify({
      kind: 'compliance.oil_due',
      severity: 'warning',
      permission: 'compliance.manage',
      params: { name: fryer.name, count: fryer.baskets ?? 0 },
      link: '/safety',
      dedupeKey: `compliance.oil:${fryer.equipmentId}:${fryer.changedAt}`,
    })
  }
}
