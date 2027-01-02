import {
  CHECK_KEYS,
  type CheckKey,
  type SetupStatus,
  type SetupStep,
  STEP_KEYS,
  type StepKey,
} from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { listMenus } from '../../catalog/index.ts'
import { storedAnswers } from '../../compliance/index.ts'
import { countPeripherals } from '../../devices/index.ts'
import { listTables } from '../../floor/index.ts'
import { entityAt, getBranch, listDevices, listUsers, markSetupComplete } from '../../identity/index.ts'
import { readNightSettings } from '../../nightlife/index.ts'
import { hasPractisedSale, listStations, practiceStatus } from '../../ordering/index.ts'
import { listSuppliers } from '../../purchasing/index.ts'
import { ingredientIndex } from '../../stock/index.ts'
import { hasConnection } from './connections.ts'
import { currentSample } from './sample.ts'

const LIVE = 'live'
/** Selling cannot start without these. Everything else can follow while the venue is open. */
const NEEDED: readonly StepKey[] = ['charges', 'menu']
const NO_TABLES = ['cloud_kitchen', 'food_truck', 'catering']
/** Kinds of venue with a pack of their own pages. */
const WITH_PACK = [
  'restaurant',
  'cafe',
  'bakery',
  'cloud_kitchen',
  'food_truck',
  'catering',
  'hotel_outlet',
  'beach_club',
  'canteen',
]
const NIGHT = ['bar', 'lounge', 'nightclub', 'shisha']

const marks = async (ctx: Ctx) =>
  new Map(
    (
      await ctx.tx
        .selectFrom('setup.mark')
        .select(['key', 'value', 'at'])
        .where('branchId', '=', ctx.branch)
        .execute()
    ).map((m) => [m.key, m]),
  )

export async function setMark(ctx: Ctx, key: string, value: 'skipped' | 'done' | null): Promise<void> {
  if (!value) {
    await ctx.tx.deleteFrom('setup.mark').where('branchId', '=', ctx.branch).where('key', '=', key).execute()
  } else {
    const set = { value, at: ctx.now.toISOString(), byName: ctx.actor.name }
    await ctx.tx
      .insertInto('setup.mark')
      .values({
        id: sql<string>`platform.stable_id(${ctx.companyId}::text, ${ctx.branch}::text, 'setup.mark', ${key}::text)`,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        key,
        ...set,
      })
      .onConflict((c) => c.columns(['branchId', 'key']).doUpdateSet(set))
      .execute()
  }
  await ctx.live('setup')
}

/** What there is of each thing, read from the module that owns it. */
async function counts(ctx: Ctx): Promise<Record<StepKey, { done: boolean; count: number | null }>> {
  const branch = await getBranch(ctx, ctx.branch)
  const tables = (await listTables(ctx)).length
  const stations = (await listStations(ctx)).length
  const dishes = (await listMenus(ctx))
    .filter((m) => m.status === 'live' && (m.branchIds === null || m.branchIds.includes(ctx.branch)))
    .reduce((sum, m) => sum + m.itemCount, 0)
  const staff = (await listUsers(ctx)).filter(
    (u) =>
      u.status === 'active' &&
      u.hasPin &&
      u.roles.some((r) => r.branchId === null || r.branchId === ctx.branch),
  ).length
  const tills = (await listDevices(ctx)).filter((d) => d.pairedAt).length + (await countPeripherals(ctx))
  const night = (await readNightSettings(ctx)).entryItemId !== null
  const ingredients = (await ingredientIndex(ctx)).filter((i) => i.status === 'active').length
  const stocked =
    (await listSuppliers(ctx)).length > 0 ||
    (await ctx.tx
      .selectFrom('setup.importRun')
      .select('id')
      .where('branchId', '=', ctx.branch)
      .where('kind', '=', 'ingredients')
      .where('undoneAt', 'is', null)
      .limit(1)
      .executeTakeFirst()) !== undefined
  const answered = (await storedAnswers(ctx, ctx.branch))?.answered ?? false
  const counted = (count: number) => ({ done: count > 0, count })
  const entity = await entityAt(ctx, branch.id)
  return {
    business: {
      done: Boolean((branch.tradeLicenceNo || entity.tradeLicenceNo) && branch.address),
      count: null,
    },
    // Hours and extras are confirmed by a person: an empty answer is an answer too.
    hours: { done: false, count: null },
    extras: { done: false, count: null },
    night: { done: night, count: null },
    // The charges in force are a suggestion until somebody has looked at them.
    charges: { done: false, count: null },
    tables: counted(tables),
    kitchen: counted(stations),
    menu: counted(dishes),
    team: counted(staff),
    tills: counted(tills),
    licences: { done: answered, count: null },
    connections: { done: await hasConnection(ctx), count: null },
    // Ingredients that recipes made by themselves have no stock and no price: that is not stock looked after.
    stock: { done: ingredients > 0 && stocked, count: ingredients },
    practice: { done: await hasPractisedSale(ctx), count: null },
  }
}

export async function setupStatus(ctx: Ctx): Promise<SetupStatus> {
  const branch = await getBranch(ctx, ctx.branch)
  const marked = await marks(ctx)
  const found = await counts(ctx)
  const noTables = branch.venueTypes.every((t) => NO_TABLES.includes(t))
  const irrelevant: Partial<Record<StepKey, boolean>> = {
    tables: noTables,
    extras: !branch.venueTypes.some((t) => WITH_PACK.includes(t)),
    night: !branch.venueTypes.some((t) => NIGHT.includes(t)),
  }
  const steps: SetupStep[] = STEP_KEYS.map((key) => {
    const { done, count } = found[key]
    const mark = marked.get(key)?.value
    const state =
      irrelevant[key] && !done
        ? 'not_needed'
        : done || mark === 'done'
          ? 'done'
          : mark === 'skipped'
            ? 'skipped'
            : 'todo'
    return { key, state, count, needed: NEEDED.includes(key) }
  })
  return {
    steps,
    missing: steps.filter((s) => s.needed && s.state !== 'done').map((s) => s.key),
    checks: CHECK_KEYS.map((key) => ({ key, done: marked.get(`check:${key}`)?.value === 'done' })),
    liveAt: marked.get(LIVE)?.at ?? null,
    sample: await currentSample(ctx),
  }
}

export async function markStep(
  ctx: Ctx,
  key: StepKey,
  mark: 'skipped' | 'done' | 'none',
): Promise<SetupStatus> {
  await setMark(ctx, key, mark === 'none' ? null : mark)
  return setupStatus(ctx)
}

export async function markCheck(ctx: Ctx, key: CheckKey, done: boolean): Promise<SetupStatus> {
  await setMark(ctx, `check:${key}`, done ? 'done' : null)
  return setupStatus(ctx)
}

export async function goLive(ctx: Ctx): Promise<SetupStatus> {
  await ctx.lock(`setup.live:${ctx.branch}`)
  const status = await setupStatus(ctx)
  if (status.liveAt) return status
  if (status.missing.length > 0) throw conflict('not_ready', 'Finish what is needed before the first sale')
  const { people } = await practiceStatus(ctx)
  if (people.length > 0) {
    const names = people.map((p) => p.userName).join(', ')
    throw conflict('still_practising', `${names} is still practising. End practice mode first`, { names })
  }
  await setMark(ctx, LIVE, 'done')
  await markSetupComplete(ctx)
  await ctx.audit('setup.went_live', { entity: 'branch', entityId: ctx.branch })
  return setupStatus(ctx)
}
