import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id } from '../shared/fields.ts'

/** Public contract of the floor module: endpoints, schemas and types. */

export const FloorTable = z.object({
  id: Id,
  branchId: Id,
  areaId: Id,
  areaName: z.string(),
  areaNameAr: z.string().nullable(),
  name: z.string(),
  seats: z.int(),
  minSeats: z.int(),
  kind: z.enum(['table', 'bar_seat', 'vip', 'sunbed', 'room']),
  smoking: z.boolean(),
  /** Can be pushed together with these. */
  combinesWith: z.array(Id),
})
export type FloorTable = z.infer<typeof FloorTable>

export const floorApi = {
  listTables: endpoint({
    method: 'GET',
    path: '/floor/tables',
    summary: 'Tables in use in this branch',
    access: 'session',
    scope: 'branch',
    response: z.array(FloorTable),
  }),
}
