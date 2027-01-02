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

/** Courses staff are trained in. A person in charge is the certified food safety supervisor of a branch. */
export const TRAINING_COURSES = [
  'basic_food_safety',
  'person_in_charge',
  'good_hygiene',
  'allergen',
  'alcohol_service',
  'fire_safety',
  'first_aid',
  'other',
] as const
export const TrainingCourse = z.enum(TRAINING_COURSES)
export type TrainingCourse = z.infer<typeof TrainingCourse>

/** A time of day, as "18:30". */
export const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'time')
