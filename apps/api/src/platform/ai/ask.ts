/** One question to a model, and the queue for those somebody waits for. No call is made inside a transaction. */
import { SYSTEM_ACTOR } from '../actor.ts'
import type { Ctx } from '../context.ts'
import { json, withSystem } from '../db.ts'
import { AppError } from '../errors.ts'
import { runAs } from '../http.ts'
import { followsCloud } from '../responsibility.ts'
import type { Services } from '../services.ts'
import { type AiGrant, grantFor, recordUse } from './account.ts'
import { providers } from './providers.ts'
import { AiError, type AiRequest, type TextProvider } from './types.ts'

let fetcher: typeof fetch = fetch
/** For tests: the stand-in answers in place of the providers. */
export const setAiFetch = (next: typeof fetch | null) => {
  fetcher = next ?? fetch
}

type Who = { companyId: string; branchId?: string | null }

/** Asks the company's model and writes down the cost. What comes back is unchecked. */
export async function askModel(
  services: Services,
  who: Who,
  purpose: string,
  request: AiRequest,
): Promise<unknown> {
  const as = { companyId: who.companyId, branchId: who.branchId ?? null, actor: SYSTEM_ACTOR }
  const grant = await runAs(services, as, (ctx) => grantFor(ctx))
  const record = (usage: Parameters<typeof recordUse>[3]) =>
    runAs(services, as, (ctx) => recordUse(ctx, grant as AiGrant, purpose, usage))
  try {
    // Where practice is on, nothing is ever sent: a kind without a made-up answer simply gets none.
    const answer = services.config.ai.practice
      ? { json: request.practice?.() ?? null, usage: { inputTokens: 0, outputTokens: 0 } }
      : await providers[grant.provider as TextProvider](request, grant, fetcher)
    await record(answer.usage)
    return answer.json
  } catch (error) {
    if (error instanceof AiError && error.usage) await record(error.usage)
    throw error
  }
}

export interface AiJob {
  /** What to send. Read inside a transaction, sent outside it. */
  prepare: (ctx: Ctx, input: never) => Promise<AiRequest>
  /** Makes something of the answer. Throws AiError when it is not what was asked for. */
  finish: (ctx: Ctx, input: never, answer: unknown) => Promise<unknown>
}

type Work = (services: Services, who: Who, input: never) => Promise<unknown>
const works = new Map<string, Work>()
/**
 * Queued work that calls a model its own way, such as pictures: it opens its own transactions, grants and records,
 * and makes every call outside them.
 */
export const aiWorkKind = (kind: string, work: Work) => {
  works.set(kind, work)
}

export async function queueAiWork(ctx: Ctx, kind: string, input: unknown): Promise<{ id: string }> {
  const id = ctx.newId()
  await ctx.tx
    .insertInto('platform.aiJob')
    .values({
      id,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      branchId: ctx.branchId,
      kind,
      input: json(input),
      status: 'waiting',
      madeBy: ctx.actor.name,
    })
    .execute()
  await ctx.live('ai', { id, branchId: null })
  return { id }
}

const kinds = new Map<string, AiJob>()
/** Each kind of work says once how it asks and what it does with the answer. */
export const aiJobKind = (kind: string, job: AiJob) => {
  kinds.set(kind, job)
}

export async function queueAiJob(ctx: Ctx, kind: string, input: unknown): Promise<{ id: string }> {
  // Fails now, and says why, rather than later in the queue.
  await grantFor(ctx)
  const id = ctx.newId()
  await ctx.tx
    .insertInto('platform.aiJob')
    .values({
      id,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      branchId: ctx.branchId,
      kind,
      input: json(input),
      status: 'waiting',
      madeBy: ctx.actor.name,
    })
    .execute()
  await ctx.live('ai', { id, branchId: null })
  return { id }
}

export async function aiJobState(ctx: Ctx, id: string) {
  return ctx.tx
    .selectFrom('platform.aiJob')
    .select(['id', 'kind', 'status', 'problem', 'result', 'input', 'createdAt', 'usedAt'])
    .where('id', '=', id)
    .executeTakeFirst()
}

/** The latest askings of one kind, newest first. */
export async function recentAiJobs(ctx: Ctx, kind: string) {
  return ctx.tx
    .selectFrom('platform.aiJob')
    .select(['id', 'status', 'problem', 'input'])
    .where('kind', '=', kind)
    .orderBy('createdAt', 'desc')
    .orderBy('id', 'desc')
    .limit(200)
    .execute()
}

/** Marks the result as taken in. False when somebody has done that already. */
export async function useAiJob(ctx: Ctx, id: string): Promise<boolean> {
  const done = await ctx.tx
    .updateTable('platform.aiJob')
    .set({ usedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .where('usedAt', 'is', null)
    .where('status', '=', 'done')
    .executeTakeFirst()
  return done.numUpdatedRows > 0n
}

const STALE_MS = 10 * 60_000

async function runNext(services: Services): Promise<boolean> {
  const now = services.clock.now()
  const job = await withSystem(services.db, async (tx) => {
    const row = await tx
      .selectFrom('platform.aiJob')
      .select(['id', 'companyId', 'branchId', 'kind', 'input'])
      .where((eb) =>
        eb.or([
          eb('status', '=', 'waiting'),
          // A server that stopped in the middle leaves it claimed.
          eb.and([
            eb('status', '=', 'working'),
            eb('claimedAt', '<', new Date(now.getTime() - STALE_MS).toISOString()),
          ]),
        ]),
      )
      .orderBy('createdAt')
      .limit(1)
      .forUpdate()
      .skipLocked()
      .executeTakeFirst()
    if (row) {
      await tx
        .updateTable('platform.aiJob')
        .set({ status: 'working', claimedAt: now.toISOString() })
        .where('id', '=', row.id)
        .execute()
    }
    return row ?? null
  })
  if (!job) return false
  const as = { companyId: job.companyId, branchId: job.branchId, actor: SYSTEM_ACTOR }
  const done = (values: { status: 'done' | 'failed'; problem?: string; result?: unknown }) =>
    runAs(services, as, async (ctx) => {
      await ctx.tx
        .updateTable('platform.aiJob')
        .set({
          status: values.status,
          problem: values.problem ?? null,
          result: values.result === undefined ? null : json(values.result),
        })
        .where('id', '=', job.id)
        .execute()
      await ctx.live('ai', { id: job.id, branchId: null })
    })
  const kind = kinds.get(job.kind)
  try {
    const work = works.get(job.kind)
    let result: unknown
    if (work) result = await work(services, job, job.input as never)
    else {
      if (!kind) throw new AiError('unknown_job')
      const request = await runAs(services, as, (ctx) => kind.prepare(ctx, job.input as never))
      const answer = await askModel(services, job, job.kind, request)
      result = await runAs(services, as, (ctx) => kind.finish(ctx, job.input as never, answer))
    }
    await done({ status: 'done', result })
  } catch (error) {
    // Only the code is kept: an error may carry what was sent.
    const code = error instanceof AiError || error instanceof AppError ? error.code : 'failed'
    if (!(error instanceof AiError || error instanceof AppError))
      services.log.error({ kind: job.kind }, 'model job failed')
    await done({ status: 'failed', problem: code })
  }
  return true
}

/** Works through the queue. Only the cloud asks models: a venue server gets the results by sync. */
export async function runAiJobs(services: Services): Promise<void> {
  if (await followsCloud(services)) return
  while (await runNext(services)) {
    // One at a time, oldest first.
  }
}

/** Keeps the queue moving while the server runs. Returns how to stop. */
export function startAiJobs(services: Services): () => Promise<void> {
  let running: Promise<void> | null = null
  const timer = setInterval(() => {
    running ??= runAiJobs(services)
      .catch(() => {})
      .finally(() => {
        running = null
      })
  }, 2_000)
  timer.unref()
  return async () => {
    clearInterval(timer)
    await running
  }
}
