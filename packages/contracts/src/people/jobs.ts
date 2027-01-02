import { z } from 'zod'
import { Id } from '../shared/fields.ts'

/** What a person does, and the short form of a person, used across the module's contracts. */

export const JOBS = [
  'manager',
  'supervisor',
  'chef',
  'cook',
  'kitchen_helper',
  'barista',
  'bartender',
  'waiter',
  'host',
  'cashier',
  'cleaner',
  'driver',
  'store_keeper',
  'shisha',
  'security',
  'other',
] as const
export const Job = z.enum(JOBS)
export type Job = z.infer<typeof Job>
export const Person = z.object({ id: Id, name: z.string(), nameAr: z.string().nullable(), job: Job })
export type Person = z.infer<typeof Person>
