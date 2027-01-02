import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, Name, Ok, OptionalText } from '../shared/fields.ts'

/** Companies with many branches: groups, price roll-outs, franchise visits and figures across branches. */

const BranchIds = z.array(Id).min(1).max(200)

export const BranchGroup = z.object({ id: Id, name: z.string(), branchIds: z.array(Id) })
export type BranchGroup = z.infer<typeof BranchGroup>

export const RolloutPrice = z.object({ menuItemId: Id, priceFils: z.int().min(0).max(100_000_000) })

export const Rollout = z.object({
  id: Id,
  name: z.string(),
  branchIds: z.array(Id),
  prices: z.array(RolloutPrice),
  startsOn: IsoDate,
  status: z.enum(['planned', 'applied', 'ended', 'cancelled']),
})
export type Rollout = z.infer<typeof Rollout>

export const AuditQuestion = z.object({ en: Name, ar: Name })
export type AuditQuestion = z.infer<typeof AuditQuestion>

export const FranchiseAudit = z.object({
  id: Id,
  branchId: Id,
  visitedOn: IsoDate,
  byName: z.string(),
  answers: z.array(z.object({ en: z.string(), ar: z.string(), ok: z.boolean() })),
  /** Share of the points met. */
  scoreBp: z.int(),
  note: z.string().nullable(),
})
export type FranchiseAudit = z.infer<typeof FranchiseAudit>

export const GroupStock = z.object({
  branches: z.array(
    z.object({
      branchId: Id,
      /** What is on the shelves, at cost. */
      worthFils: z.int(),
      /** Found missing by counts in the period. */
      missingFils: z.int(),
      wasteFils: z.int(),
      counts: z.int(),
    }),
  ),
  ingredients: z.array(
    z.object({
      ingredientId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      baseUnit: z.string(),
      onHand: z.array(z.object({ branchId: Id, qty: z.int(), low: z.boolean() })),
    }),
  ),
})
export type GroupStock = z.infer<typeof GroupStock>

const head = { access: 'segments.groups', wholeCompany: true } as const
const headWrite = { ...head, only: 'cloud' } as const

export const manyBranchesApi = {
  branchGroups: endpoint({
    method: 'GET',
    path: '/segments/groups/branch-groups',
    summary: 'Groups of branches',
    ...head,
    response: z.array(BranchGroup),
  }),
  saveBranchGroup: endpoint({
    method: 'PUT',
    path: '/segments/groups/branch-groups/:id',
    summary: 'Add or change a group of branches',
    ...headWrite,
    params: IdParams,
    body: z.object({ name: Name, branchIds: BranchIds }),
    response: Ok,
  }),
  removeBranchGroup: endpoint({
    method: 'DELETE',
    path: '/segments/groups/branch-groups/:id',
    summary: 'Remove a group of branches',
    ...headWrite,
    params: IdParams,
    response: Ok,
  }),
  setAreaManager: endpoint({
    method: 'POST',
    path: '/segments/groups/branch-groups/:id/manager',
    summary: 'Make somebody the manager of every branch of a group',
    ...headWrite,
    params: IdParams,
    body: z.object({ userId: Id }),
    response: Ok,
  }),

  rollouts: endpoint({
    method: 'GET',
    path: '/segments/groups/rollouts',
    summary: 'Price changes planned for branches',
    ...head,
    response: z.array(Rollout),
  }),
  planRollout: endpoint({
    method: 'PUT',
    path: '/segments/groups/rollouts/:id',
    summary: 'New prices for some branches from a day on',
    ...headWrite,
    params: IdParams,
    body: z.object({
      name: Name,
      branchIds: BranchIds,
      prices: z.array(RolloutPrice).min(1).max(100),
      startsOn: IsoDate,
    }),
    response: Ok,
  }),
  endRollout: endpoint({
    method: 'POST',
    path: '/segments/groups/rollouts/:id/end',
    summary: 'Call off a planned change, or take back one that runs',
    ...headWrite,
    params: IdParams,
    response: Ok,
  }),

  auditQuestions: endpoint({
    method: 'GET',
    path: '/segments/groups/audit-questions',
    summary: 'What is checked on a franchise visit',
    ...head,
    response: z.array(AuditQuestion),
  }),
  saveAuditQuestions: endpoint({
    method: 'PUT',
    path: '/segments/groups/audit-questions',
    summary: 'Change what is checked',
    ...headWrite,
    body: z.object({ questions: z.array(AuditQuestion).min(1).max(40) }),
    response: Ok,
  }),
  audits: endpoint({
    method: 'GET',
    path: '/segments/groups/audits',
    summary: 'Franchise visits and their scores',
    ...head,
    response: z.array(FranchiseAudit),
  }),
  addAudit: endpoint({
    method: 'PUT',
    path: '/segments/groups/audits/:id',
    summary: 'Note a franchise visit',
    ...headWrite,
    params: IdParams,
    body: z.object({
      branchId: Id,
      visitedOn: IsoDate,
      answers: z
        .array(z.object({ en: Name, ar: Name, ok: z.boolean() }))
        .min(1)
        .max(40),
      note: OptionalText,
    }),
    response: Ok,
  }),

  stock: endpoint({
    method: 'GET',
    path: '/segments/groups/stock',
    summary: 'Stock, losses and low items of every branch side by side',
    access: 'stock.view',
    wholeCompany: true,
    query: z.object({ from: IsoDate, to: IsoDate }),
    response: GroupStock,
  }),
}
