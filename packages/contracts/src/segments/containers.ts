import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Name, Ok, OptionalText } from '../shared/fields.ts'

/** Trays, pots and other things that go out with food and must come home. */

const Money = z.int().min(0).max(10_000_000)
const Count = z.int().min(0).max(10_000)

export const ContainerInput = z.object({
  name: Name,
  nameAr: OptionalText,
  /** Asked for each one that goes out. */
  depositFils: Money,
  /** How many the venue has. */
  owned: Count.min(1),
  archived: z.boolean().default(false),
})
export type ContainerInput = z.input<typeof ContainerInput>

export const Container = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  depositFils: z.int(),
  owned: z.int(),
  /** Not here: out with somebody, or not coming back. */
  out: z.int(),
})
export type Container = z.infer<typeof Container>

export const ContainerLoan = z.object({
  id: Id,
  containerId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  holderName: z.string(),
  holderPhone: z.string().nullable(),
  note: z.string().nullable(),
  outAt: IsoDateTime,
  outByName: z.string(),
  dueOn: IsoDate.nullable(),
  overdue: z.boolean(),
  qty: z.int(),
  /** Still with them. */
  outstanding: z.int(),
  lost: z.int(),
  /** Money of theirs still held for this loan. */
  heldFils: z.int(),
})
export type ContainerLoan = z.infer<typeof ContainerLoan>

export const ContainerBoard = z.object({
  containers: z.array(Container),
  /** Everything still out, and what is settled with money still held. */
  loans: z.array(ContainerLoan),
})
export type ContainerBoard = z.infer<typeof ContainerBoard>

export const ContainerLendInput = z.object({
  containerId: Id,
  qty: Count.min(1),
  holderName: z.string().trim().min(2).max(80),
  holderPhone: OptionalText,
  dueOn: IsoDate.nullish(),
  note: OptionalText,
  deposit: z
    .object({ paymentId: Id, method: z.enum(['cash', 'card', 'bank_transfer']), amountFils: Money.min(1) })
    .nullish(),
})
export type ContainerLendInput = z.input<typeof ContainerLendInput>

export const ContainerReturnInput = z
  .object({
    returnId: Id,
    back: Count.default(0),
    /** Broken or not coming back. */
    lost: Count.default(0),
    /** Give the deposit back now. Only when everything is home. */
    refund: z.object({ refundId: Id, cardDone: z.boolean().default(false) }).nullish(),
  })
  .refine((r) => r.back + r.lost > 0, { message: 'Say how many', path: ['back'] })
export type ContainerReturnInput = z.input<typeof ContainerReturnInput>

export const containersApi = {
  board: endpoint({
    method: 'GET',
    path: '/segments/containers',
    summary: 'Who has which tray or pot, since when, and what is held for it',
    access: 'segments.containers',
    scope: 'branch',
    response: ContainerBoard,
  }),
  save: endpoint({
    method: 'PUT',
    path: '/segments/containers/:id',
    summary: 'Add or change a kind of container',
    access: 'segments.setup',
    scope: 'branch',
    params: IdParams,
    body: ContainerInput,
    response: Ok,
  }),
  lend: endpoint({
    method: 'PUT',
    path: '/segments/container-loans/:id',
    summary: 'Containers go out with somebody, with their deposit',
    access: 'segments.containers',
    scope: 'branch',
    params: IdParams,
    body: ContainerLendInput,
    response: Ok,
  }),
  takeBack: endpoint({
    method: 'POST',
    path: '/segments/container-loans/:id/return',
    summary: 'Containers came home, or will not',
    access: 'segments.containers',
    scope: 'branch',
    approval: true,
    params: IdParams,
    body: ContainerReturnInput,
    response: Ok,
  }),
}
