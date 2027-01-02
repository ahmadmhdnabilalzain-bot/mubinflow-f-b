import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Ok } from '../shared/fields.ts'

/** Electricity, water, gas and district cooling against sales. */

export const Utility = z.enum(['electricity', 'water', 'gas', 'cooling'])
export type Utility = z.infer<typeof Utility>

export const EnergyBillInput = z
  .object({
    utility: Utility,
    from: IsoDate,
    to: IsoDate,
    /** In the unit the bill counts in, times 1000. */
    unitsMilli: z.int().min(1).max(100_000_000_000),
    costFils: z.int().min(1).max(1_000_000_000),
    purchasingBillId: Id.nullish(),
  })
  .refine((b) => b.to >= b.from, { message: 'The period ends before it starts', path: ['to'] })
export type EnergyBillInput = z.input<typeof EnergyBillInput>

export const MeterReadingInput = z.object({
  utility: Utility,
  valueMilli: z.int().min(0).max(100_000_000_000),
  moment: z.enum(['closing', 'opening']),
})
export type MeterReadingInput = z.input<typeof MeterReadingInput>

export const EnergyBoard = z.object({
  /** The newest bill of each utility against the sales of its days. Empty without the right to see figures. */
  utilities: z.array(
    z.object({
      utility: Utility,
      from: IsoDate,
      to: IsoDate,
      costFils: z.int(),
      unitsMilli: z.int(),
      perDayFils: z.int(),
      shareOfSalesBp: z.int().nullable(),
      closedPerDayFils: z.int().nullable(),
      closedShareBp: z.int().nullable(),
      /** Nights the meter was read on both sides, in the last 90 days. */
      nights: z.int(),
      hours: z.array(z.object({ hour: z.int(), costFils: z.int(), salesFils: z.int(), closed: z.boolean() })),
    }),
  ),
  /** Bills entered in purchasing as utilities, not yet read here. */
  waiting: z.array(
    z.object({
      purchasingBillId: Id,
      date: IsoDate,
      number: z.string(),
      supplierName: z.string(),
      costFils: z.int(),
    }),
  ),
  readings: z.array(
    z.object({
      id: Id,
      utility: Utility,
      at: IsoDateTime,
      valueMilli: z.int(),
      moment: z.enum(['closing', 'opening']),
      byName: z.string(),
    }),
  ),
})
export type EnergyBoard = z.infer<typeof EnergyBoard>

export const energyApi = {
  board: endpoint({
    method: 'GET',
    path: '/insights/energy',
    summary: 'Energy and water against sales, hour by hour',
    access: 'insights.meter',
    scope: 'branch',
    response: EnergyBoard,
  }),
  saveBill: endpoint({
    method: 'PUT',
    path: '/insights/energy/bills/:id',
    summary: 'What an energy or water bill says',
    access: 'insights.view',
    scope: 'branch',
    params: IdParams,
    body: EnergyBillInput,
    response: Ok,
  }),
  readMeter: endpoint({
    method: 'PUT',
    path: '/insights/energy/readings/:id',
    summary: 'Read a meter when locking up or opening',
    access: 'insights.meter',
    scope: 'branch',
    params: IdParams,
    body: MeterReadingInput,
    response: Ok,
  }),
}
