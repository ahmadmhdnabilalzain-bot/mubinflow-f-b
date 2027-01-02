import type {
  ApprovalRequestRow,
  BodyOf,
  Endpoint,
  identityApi,
  ParamsOf,
  Permission,
} from '@mubinflow/contracts'
import * as contracts from '@mubinflow/contracts'
import { can, reachesBranch } from '../../../platform/actor.ts'
import { actionHash } from '../../../platform/approval-action.ts'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken, newToken } from '../../../platform/crypto.ts'
import { json } from '../../../platform/db.ts'
import { conflict, forbidden, invalid, notFound } from '../../../platform/errors.ts'

/** How long a question waits for an answer, and then how long the answer can be used. */
const WAIT_MINUTES = 5
const USE_SECONDS = 120

type Action = BodyOf<typeof identityApi.askApproval>['action']

/** The operation the request is for. Only ones a manager can say yes to, and only with a body it accepts. */
function operationOf(action: Action) {
  for (const [name, api] of Object.entries(contracts)) {
    if (!name.endsWith('Api')) continue
    for (const endpoint of Object.values(api as Record<string, Endpoint>)) {
      if (endpoint.method !== action.method || !endpoint.approval) continue
      const pattern = new RegExp(`^${endpoint.path.replace(/:\w+/g, '[^/]+')}$`)
      if (!pattern.test(action.path)) continue
      if (endpoint.body && !endpoint.body.safeParse(action.body ?? {}).success) continue
      return endpoint
    }
  }
  throw invalid('approval_action', 'This cannot be approved from a phone')
}

/** What will really happen, as the module that owns the thing reads it. Never in the words of the one who asks. */
export interface Subject {
  name?: string
  nameAr?: string | null
  /** The money at stake. */
  amountFils?: number
  /** What it costs now and what it will cost after a yes. */
  fromFils?: number
  toFils?: number
}
type Describer<E> = (ctx: Ctx, request: { params: ParamsOf<E>; body: BodyOf<E> }) => Promise<Subject | null>

const describers = new Map<string, { endpoint: Endpoint; describe: Describer<Endpoint> }>()
const keyOf = (endpoint: { method: string; path: string }) => `${endpoint.method} ${endpoint.path}`

/** Every endpoint that can be approved has one: a test fails for a new kind without it. */
export function describeApproval<E extends Endpoint>(endpoint: E, describe: Describer<E>): void {
  describers.set(keyOf(endpoint), { endpoint, describe: describe as unknown as Describer<Endpoint> })
}

export const describedApprovals = (): string[] => [...describers.keys()]

const pattern = (path: string) => new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`)

export async function describeAction(ctx: Ctx, action: Action): Promise<Subject | null> {
  for (const { endpoint, describe } of describers.values()) {
    const found = endpoint.method === action.method ? pattern(endpoint.path).exec(action.path) : null
    if (!found) continue
    return describe(ctx, { params: { ...found.groups }, body: action.body ?? {} } as never)
  }
  return null
}

/** What is at stake, read from the request. */
function figuresOf(action: Action | null): ApprovalRequestRow['figures'] {
  const body = (action?.body ?? {}) as Record<string, unknown>
  const number = (value: unknown) => (typeof value === 'number' ? Math.round(value) : undefined)
  const amount = number(body.amountFils) ?? (body.kind === 'amount' ? number(body.value) : undefined)
  const percent = body.kind === 'percent' ? number(body.value) : undefined
  return {
    ...(amount === undefined ? {} : { amountFils: amount }),
    ...(percent === undefined ? {} : { percentBp: percent }),
    ...(typeof body.reason === 'string' ? { reason: body.reason.slice(0, 200) } : {}),
  }
}

export async function askApproval(ctx: Ctx, input: BodyOf<typeof identityApi.askApproval>) {
  const id = ctx.newId()
  const operation = operationOf(input.action)
  // Work in a branch is approved in that branch; only work of the whole company carries none.
  const branchId = operation.scope === 'branch' ? (ctx.actor.homeBranchId ?? input.branchId ?? null) : null
  if (operation.scope === 'branch' && (!branchId || !reachesBranch(ctx.actor, branchId))) {
    throw invalid('branch_required', 'Choose a branch first')
  }
  const expiresAt = new Date(ctx.now.getTime() + WAIT_MINUTES * 60_000).toISOString()
  await ctx.tx
    .insertInto('identity.approvalRequest')
    .values({
      id,
      companyId: ctx.companyId,
      branchId,
      permission: input.permission,
      what: input.what ?? null,
      action: json(input.action),
      requestedBy: ctx.actor.id as string,
      requestedName: ctx.actor.name,
      askedAt: ctx.now.toISOString(),
      expiresAt,
    })
    .execute()
  // Whoever could type their PIN for it is told, on their phone too.
  await ctx.notify({
    kind: 'identity.approval_asked',
    permission: input.permission as Permission,
    branchId,
    severity: 'warning',
    params: { name: ctx.actor.name },
    link: '/approvals',
    dedupeKey: `identity.approval_asked:${id}`,
  })
  await ctx.live('approvals', { branchId })
  return { id, expiresAt }
}

const mayDecide = (ctx: Ctx, row: { permission: string; branchId: string | null; requestedBy: string }) =>
  row.requestedBy !== ctx.actor.id &&
  (row.branchId
    ? can(ctx.actor, row.permission as Permission, row.branchId)
    : ctx.actor.everywhere.has(row.permission as Permission))

/** The questions this person can answer. */
export async function waitingApprovals(ctx: Ctx): Promise<ApprovalRequestRow[]> {
  const rows = await ctx.tx
    .selectFrom('identity.approvalRequest')
    .selectAll()
    .where('state', '=', 'waiting')
    .where('expiresAt', '>', ctx.now.toISOString())
    .orderBy('askedAt')
    .limit(100)
    .execute()
  return Promise.all(
    rows
      .filter((row) => mayDecide(ctx, row))
      .map(async (row) => {
        const action = row.action as Action | null
        const subject = action && (await describeAction(ctx, action))
        return {
          id: row.id,
          permission: row.permission,
          what: row.what,
          subject: subject && {
            name: subject.name ?? '',
            nameAr: subject.nameAr ?? null,
            amountFils: subject.amountFils ?? null,
            fromFils: subject.fromFils ?? null,
            toFils: subject.toFils ?? null,
          },
          figures: figuresOf(action),
          requestedName: row.requestedName,
          askedAt: row.askedAt,
        }
      }),
  )
}

const locked = (ctx: Ctx, id: string) =>
  ctx.tx
    .selectFrom('identity.approvalRequest')
    .selectAll()
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()

export async function decideApproval(ctx: Ctx, id: string, approve: boolean) {
  const row = await locked(ctx, id)
  if (!row) throw notFound('Question')
  if (!mayDecide(ctx, row)) throw forbidden(row.permission as Permission)
  if (row.state !== 'waiting' || row.expiresAt <= ctx.now.toISOString()) {
    throw conflict('approval_gone', 'This was already answered, or asked too long ago')
  }
  await ctx.tx
    .updateTable('identity.approvalRequest')
    .set({
      state: approve ? 'approved' : 'refused',
      decidedBy: ctx.actor.id,
      decidedName: ctx.actor.name,
      expiresAt: new Date(ctx.now.getTime() + USE_SECONDS * 1_000).toISOString(),
    })
    .where('id', '=', id)
    .execute()
  await ctx.audit(approve ? 'identity.approval_given' : 'identity.approval_refused', {
    details: { permission: row.permission, for: row.requestedName },
  })
  await ctx.live('approvals', { branchId: row.branchId })
  return { ok: true as const }
}

/** The one who asked looks for the answer. A yes is handed out once, as the token a PIN would have given. */
export async function collectApproval(ctx: Ctx, id: string) {
  const row = await locked(ctx, id)
  if (!row || row.requestedBy !== ctx.actor.id) throw notFound('Question')
  const none = { approvalToken: null, approverName: row.decidedName }
  if (row.state === 'refused') return { state: 'refused' as const, ...none }
  if (row.state === 'used' || row.expiresAt <= ctx.now.toISOString())
    return { state: 'gone' as const, ...none }
  if (row.state === 'waiting') return { state: 'waiting' as const, ...none }
  const approvalToken = newToken()
  await ctx.tx
    .insertInto('identity.approval')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: row.branchId,
      permission: row.permission,
      approverId: row.decidedBy as string,
      requestedBy: ctx.actor.id,
      tokenHash: hashToken(approvalToken),
      actionHash: (() => {
        const action = row.action as Action
        return actionHash(action.method, action.path, action.body)
      })(),
      expiresAt: row.expiresAt,
    })
    .execute()
  await ctx.tx.updateTable('identity.approvalRequest').set({ state: 'used' }).where('id', '=', id).execute()
  return { state: 'approved' as const, approvalToken, approverName: row.decidedName }
}
