import type { z } from 'zod'
import type { Permission } from '../permissions.ts'

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/**
 * One API operation, shared by the server that implements it and the screens that call it.
 *
 * access: 'public' needs no login, 'session' any logged-in person, 'guest' a table or ordering guest,
 *         'device' a paired device, 'operator' the product's own staff, otherwise the permission required.
 * scope:  'branch' operations act on the branch in the X-Branch-Id header. When a venue runs its own server,
 *         they are carried out there. 'company' operations work on shared data such as menus.
 * only:   'cloud' operations decide about the whole company, such as adding branches. A connected venue server refuses them.
 * wholeCompany: changes or shows what all branches share, so the permission must be held in every branch.
 * approval: a manager's PIN can stand in when the person lacks the permission.
 * limit:  for 'public' operations, how often one internet address may ask, per branch in the path. Be generous: a mobile
 *         network shares one address between many phones. On 'guest' operations it counts per guest session.
 */
export interface Endpoint<
  Params extends z.ZodType = z.ZodType,
  Query extends z.ZodType = z.ZodType,
  Body extends z.ZodType = z.ZodType,
  Response extends z.ZodType = z.ZodType,
> {
  method: Method
  path: string
  summary: string
  access: 'public' | 'session' | 'guest' | 'device' | 'operator' | Permission
  scope?: 'company' | 'branch'
  only?: 'cloud'
  approval?: boolean
  wholeCompany?: boolean
  limit?: { max: number; minutes: number }
  /** The answer holds a code or token. It is then never stored, so a repeated request runs again. */
  secret?: boolean
  params?: Params
  query?: Query
  body?: Body
  response: Response
}

export function endpoint<
  Params extends z.ZodType = z.ZodUndefined,
  Query extends z.ZodType = z.ZodUndefined,
  Body extends z.ZodType = z.ZodUndefined,
  Response extends z.ZodType = z.ZodType,
>(def: Endpoint<Params, Query, Body, Response>): Endpoint<Params, Query, Body, Response> {
  return def
}

export type ParamsOf<E> = E extends Endpoint<infer P, z.ZodType, z.ZodType, z.ZodType> ? z.output<P> : never
export type QueryOf<E> = E extends Endpoint<z.ZodType, infer Q, z.ZodType, z.ZodType> ? z.output<Q> : never
export type QueryInput<E> = E extends Endpoint<z.ZodType, infer Q, z.ZodType, z.ZodType> ? z.input<Q> : never
export type BodyOf<E> = E extends Endpoint<z.ZodType, z.ZodType, infer B, z.ZodType> ? z.output<B> : never
export type BodyInput<E> = E extends Endpoint<z.ZodType, z.ZodType, infer B, z.ZodType> ? z.input<B> : never
export type ResponseOf<E> = E extends Endpoint<z.ZodType, z.ZodType, z.ZodType, infer R> ? z.output<R> : never
export type ResponseInput<E> =
  E extends Endpoint<z.ZodType, z.ZodType, z.ZodType, infer R> ? z.input<R> : never
