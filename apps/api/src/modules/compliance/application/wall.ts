import type { BodyOf, Wall, WallThing, wallApi } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { wallRulesFor } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { byWallState, wallState } from '../domain/wall.ts'
import { idOf, profileOf, storedAnswers } from './setup.ts'
import { checkFiles, currentBranch, own, today } from './shared.ts'

/** The certificate now current for each licence the branch holds, by its rule. */
async function currentPapers(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('compliance.item as i')
    .innerJoin('compliance.itemRecord as r', 'r.itemId', 'i.id')
    .select(['i.ruleKey', 'r.id', 'r.number', 'r.expiresOn'])
    .where('i.branchId', '=', ctx.branch)
    .where('i.applies', '=', true)
    .where('i.ruleKey', 'is not', null)
    .orderBy('r.recordedAt')
    .orderBy('r.id')
    .execute()
  return new Map(rows.map((r) => [r.ruleKey as string, r]))
}

export async function wall(ctx: Ctx): Promise<Wall> {
  const branch = await currentBranch(ctx)
  const day = today(ctx)
  const profile = profileOf(branch, (await storedAnswers(ctx, branch.id))?.answers ?? {})
  const saved = await ctx.tx
    .selectFrom('compliance.wallItem')
    .select(['key', 'title', 'notNeededReason'])
    .where('branchId', '=', branch.id)
    .orderBy('createdAt')
    .orderBy('key')
    .execute()
  const checks = await ctx.tx
    .selectFrom('compliance.wallCheck')
    .selectAll()
    .distinctOn('key')
    .where('branchId', '=', branch.id)
    .orderBy('key')
    .orderBy('checkedAt', 'desc')
    .orderBy('id', 'desc')
    .execute()
  const papers = await currentPapers(ctx)
  const said = new Map(saved.map((s) => [s.key, s]))
  const looked = new Map(checks.map((c) => [c.key, c]))

  const listed = [
    ...wallRulesFor(profile, day).map((rule) => ({
      key: rule.key,
      kind: rule.kind,
      title: rule.name,
      unsure: rule.confidence === 'unclear',
      print: rule.print ?? null,
      paper: rule.papers?.map((k) => papers.get(k)).find((p) => p !== undefined),
    })),
    ...saved
      .filter((s) => s.title !== null)
      .map((s) => ({
        key: s.key,
        kind: 'own' as const,
        title: own(s.title as string),
        unsure: false,
        print: null,
        paper: undefined,
      })),
  ]
  const things: WallThing[] = listed.map(({ paper, ...thing }) => {
    const last = looked.get(thing.key)
    const reason = said.get(thing.key)?.notNeededReason ?? null
    return {
      ...thing,
      state: wallState({
        notNeeded: reason !== null,
        expiresOn: paper?.expiresOn ?? null,
        currentRecordId: paper?.id ?? null,
        last: last
          ? { seen: last.state as 'ok', recordId: last.recordId, day: localDate(new Date(last.checkedAt)) }
          : null,
        today: day,
      }),
      expiresOn: paper?.expiresOn ?? null,
      number: paper?.number ?? null,
      notNeededReason: reason,
      last: last
        ? {
            seen: last.state as 'ok',
            photoId: last.photoId,
            note: last.note,
            byName: last.checkedByName,
            at: last.checkedAt,
          }
        : null,
    }
  })
  things.sort(byWallState)
  return { openCount: things.filter((x) => x.state !== 'ok' && x.state !== 'off').length, things }
}

async function thingOf(ctx: Ctx, key: string) {
  const found = (await wall(ctx)).things.find((x) => x.key === key)
  if (!found) throw notFound('Sign')
  return found
}

export async function checkWall(ctx: Ctx, body: BodyOf<typeof wallApi.check>) {
  await thingOf(ctx, body.key)
  if (body.seen === 'ok' && !body.photoId) {
    throw invalid('wall_photo_needed', 'Take a photo of it on the wall')
  }
  if (body.photoId) {
    await checkFiles(ctx, [body.photoId])
    await protectFile(ctx, body.photoId, 'compliance.record')
  }
  const rule = wallRulesFor(
    profileOf(await currentBranch(ctx), (await storedAnswers(ctx, ctx.branch))?.answers ?? {}),
    today(ctx),
  ).find((r) => r.key === body.key)
  const papers = await currentPapers(ctx)
  await ctx.tx
    .insertInto('compliance.wallCheck')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      key: body.key,
      state: body.seen,
      photoId: body.photoId ?? null,
      note: body.note || null,
      recordId: rule?.papers?.map((k) => papers.get(k)?.id).find((id) => id !== undefined) ?? null,
      checkedByName: ctx.actor.name,
      checkedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('compliance.wall_checked', {
    entity: 'branch',
    entityId: ctx.branch,
    details: { key: body.key, seen: body.seen },
  })
  await ctx.live('compliance')
  return { ok: true as const }
}

export async function needOnWall(ctx: Ctx, body: BodyOf<typeof wallApi.need>) {
  await thingOf(ctx, body.key)
  const reason = body.notNeededReason || null
  await ctx.tx
    .insertInto('compliance.wallItem')
    .values({
      id: idOf(ctx, 'compliance.wall_item', ctx.branch, body.key),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      key: body.key,
      notNeededReason: reason,
    })
    .onConflict((c) => c.columns(['companyId', 'branchId', 'key']).doUpdateSet({ notNeededReason: reason }))
    .execute()
  await ctx.audit('compliance.wall_need', {
    entity: 'branch',
    entityId: ctx.branch,
    details: { key: body.key, reason },
  })
  await ctx.live('compliance')
  return { ok: true as const }
}

export async function addToWall(ctx: Ctx, body: BodyOf<typeof wallApi.add>) {
  const key = `own_${ctx.newId()}`
  await ctx.tx
    .insertInto('compliance.wallItem')
    .values({
      id: idOf(ctx, 'compliance.wall_item', ctx.branch, key),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      key,
      title: body.title,
    })
    .execute()
  await ctx.audit('compliance.wall_added', {
    entity: 'branch',
    entityId: ctx.branch,
    details: { title: body.title },
  })
  await ctx.live('compliance')
  return { key }
}
