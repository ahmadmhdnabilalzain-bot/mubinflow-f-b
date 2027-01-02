import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDateTime } from '../shared/fields.ts'

/** The mistakes and returns book: dishes that came back, why, and what was done. */

export const RETURN_PROBLEMS = [
  'not_liked',
  'wrong_dish',
  'cold',
  'burnt_or_raw',
  'foreign_object',
  'allergy',
  'late',
  'wrong_table',
  'other',
] as const
export const ReturnProblem = z.enum(RETURN_PROBLEMS)
export type ReturnProblem = z.infer<typeof ReturnProblem>

export const RETURN_SOURCES = ['kitchen', 'service', 'taste', 'supplier', 'unknown'] as const
export const ReturnSource = z.enum(RETURN_SOURCES)
export type ReturnSource = z.infer<typeof ReturnSource>

/** swapped and removed both take the dish off the bill. A swap is followed by ordering the other dish. */
export const RETURN_OUTCOMES = ['remade', 'swapped', 'removed', 'nothing'] as const
export const ReturnOutcome = z.enum(RETURN_OUTCOMES)
export type ReturnOutcome = z.infer<typeof ReturnOutcome>

/** Part of the day it came back, by the venue's clock. */
export const DAY_PARTS = ['morning', 'afternoon', 'evening', 'night'] as const
export const DayPart = z.enum(DAY_PARTS)
export type DayPart = z.infer<typeof DayPart>

const Note = z.string().trim().max(500)

export const ReturnInput = z.object({
  /** In thousandths, like the line. Left out: all of it. */
  qty: z.int().min(1).optional(),
  problem: ReturnProblem,
  source: ReturnSource.default('unknown'),
  outcome: ReturnOutcome,
  note: Note.optional(),
  photoFileId: Id.optional(),
  /** The words on the cancellation when the dish is taken off the bill. */
  reason: z.string().trim().min(1).max(200).optional(),
})
export type ReturnInput = z.input<typeof ReturnInput>

export const ReturnNote = z.object({
  id: Id,
  text: z.string().nullable(),
  source: ReturnSource.nullable(),
  byName: z.string(),
  at: IsoDateTime,
})
export type ReturnNote = z.infer<typeof ReturnNote>

export const DishReturn = z.object({
  id: Id,
  orderId: Id,
  orderNumber: z.int(),
  name: z.string(),
  nameAr: z.string().nullable(),
  qty: z.int(),
  problem: ReturnProblem,
  source: ReturnSource,
  outcome: ReturnOutcome,
  note: z.string().nullable(),
  photoFileId: Id.nullable(),
  stationName: z.string().nullable(),
  stationNameAr: z.string().nullable(),
  waiterName: z.string().nullable(),
  cookName: z.string().nullable(),
  recordedByName: z.string(),
  at: IsoDateTime,
  dayPart: DayPart,
  /** Null when the dish has no recipe, so what it cost is not known. */
  foodCostFils: z.int().nullable(),
  /** What was taken off the bill. */
  lostFils: z.int(),
  notes: z.array(ReturnNote),
})
export type DishReturn = z.infer<typeof DishReturn>

const Figures = z.object({ count: z.int(), foodCostFils: z.int(), lostFils: z.int() })
export const ReturnGroup = Figures.extend({
  key: z.string(),
  name: z.string().nullable(),
  nameAr: z.string().nullable(),
  /** How often the same came back the month before. */
  countBefore: z.int(),
})
export type ReturnGroup = z.infer<typeof ReturnGroup>

export const ReturnsBook = z.object({
  month: z.string(),
  total: Figures,
  before: Figures,
  byDish: z.array(ReturnGroup),
  byProblem: z.array(ReturnGroup),
  bySource: z.array(ReturnGroup),
  byStation: z.array(ReturnGroup),
  byPerson: z.array(ReturnGroup),
  byDayPart: z.array(ReturnGroup),
  returns: z.array(DishReturn),
})
export type ReturnsBook = z.infer<typeof ReturnsBook>

/** One that a person had a part in, without anybody else's name. */
export const MyReturn = DishReturn.pick({
  id: true,
  name: true,
  nameAr: true,
  problem: true,
  outcome: true,
  at: true,
}).extend({ orderNumber: z.int(), mySides: z.array(z.string()) })
export type MyReturn = z.infer<typeof MyReturn>

const branch = { scope: 'branch' } as const

export const returnsApi = {
  record: endpoint({
    method: 'POST',
    path: '/ordering/lines/:id/came-back',
    summary: 'Record that a sent dish came back, and what was done about it',
    ...branch,
    // Waiters, the till and the kitchen may all say it: the server asks for one of those rights.
    access: 'session',
    approval: true,
    params: z.object({ id: Id }),
    body: ReturnInput,
    response: z.object({ id: Id, orderId: Id }),
  }),
  book: endpoint({
    method: 'GET',
    path: '/ordering/returns',
    summary: 'Returns and mistakes of one month, against the month before',
    ...branch,
    access: 'ordering.view_history',
    query: z.object({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/) }),
    response: ReturnsBook,
  }),
  add: endpoint({
    method: 'POST',
    path: '/ordering/returns/:id/notes',
    summary: 'Add your side of it, or say where it happened',
    ...branch,
    access: 'session',
    params: z.object({ id: Id }),
    body: z.object({ text: Note.optional(), source: ReturnSource.optional() }),
    response: z.object({ ok: z.literal(true) }),
  }),
  mine: endpoint({
    method: 'GET',
    path: '/ordering/returns/mine',
    summary: 'Dishes I sent out or cooked that came back lately',
    ...branch,
    access: 'session',
    response: z.object({ returns: z.array(MyReturn) }),
  }),
}
