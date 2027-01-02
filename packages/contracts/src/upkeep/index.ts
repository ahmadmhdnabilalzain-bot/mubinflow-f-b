import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Ok } from '../shared/fields.ts'

/** Public contract of the upkeep module: endpoints, schemas and types. */

export const RunKind = z.enum(['backup', 'restore_test', 'copy', 'update', 'certificate', 'drill'])
export type RunKind = z.infer<typeof RunKind>

/**
 * One line of a status file, written by the tools that back up and update a server (folder `deploy`). They know nothing
 * of companies. The server reads the lines and keeps them.
 */
export const StatusLine = z.object({
  id: z.uuid(),
  kind: RunKind,
  ok: z.boolean(),
  at: IsoDateTime,
  detail: z.string().max(200).default(''),
  size: z.int().min(0).nullable().default(null),
})
export type StatusLine = z.infer<typeof StatusLine>

export const HealthKey = z.enum([
  'database',
  'disk',
  'disk_encryption',
  'clock',
  'backup',
  'restore_test',
  'drill',
  'copy',
  'cloud',
  'update',
  'certificate',
])
export type HealthKey = z.infer<typeof HealthKey>

/** ok: fine. warn: look at it. bad: act today. off: not set up. */
export const HealthLevel = z.enum(['ok', 'warn', 'bad', 'off'])
export type HealthLevel = z.infer<typeof HealthLevel>

export const HealthCheck = z.object({
  /** One of HealthKey, or the name another module registered. */
  key: z.string(),
  level: HealthLevel,
  /** Which sentence to show: the text "health.<key>.<code>", and for advice "advice.<key>.<code>". */
  code: z.string(),
  params: z.record(z.string(), z.union([z.string(), z.number()])),
})
export type HealthCheck = z.infer<typeof HealthCheck>

/** A venue server as the cloud sees it. */
export const VenueHealth = z.object({
  branchId: Id,
  name: z.string(),
  online: z.boolean(),
  lastSeenAt: IsoDateTime.nullable(),
  checks: z.array(HealthCheck),
})
export type VenueHealth = z.infer<typeof VenueHealth>

export const Health = z.object({
  isVenueServer: z.boolean(),
  checks: z.array(HealthCheck),
  venues: z.array(VenueHealth),
})
export type Health = z.infer<typeof Health>

/** What a server says about itself to whoever helps, with nothing that names a person. */
export const SupportBundle = z.object({
  madeAt: IsoDateTime,
  server: z.object({ kind: z.enum(['cloud', 'venue']), databaseSteps: z.int(), node: z.string() }),
  checks: z.array(HealthCheck),
  runs: z.array(StatusLine.omit({ id: true })),
  errors: z.array(
    z.object({
      at: IsoDateTime,
      method: z.string(),
      route: z.string(),
      name: z.string(),
      code: z.string().nullable(),
    }),
  ),
  events: z.array(z.object({ handler: z.string(), status: z.string(), count: z.int() })),
  /** What other modules add, such as the printers' states. */
  sections: z.record(z.string(), z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()])))),
})
export type SupportBundle = z.infer<typeof SupportBundle>

/** How much of the last 30 days this server was running, as it saw itself. */
export const Uptime = z.object({
  percent: z.number().min(0).max(100).nullable(),
  since: IsoDateTime.nullable(),
  downMinutes: z.int().min(0),
  /** Announced work outside opening hours, counted apart: it is neither up nor down time. */
  plannedMinutes: z.int().min(0),
  /** What the seller aims for, where it has said. */
  targetPercent: z.number().nullable(),
  /** The last 30 days, oldest first, by the UAE's calendar. Null: not watched, or announced work all day. */
  days: z.array(z.object({ date: IsoDate, percent: z.number().min(0).max(100).nullable() })),
})
export type Uptime = z.infer<typeof Uptime>

/** The only things support may ask to press: neither touches money or records. */
export const HelpKind = z.enum(['restart_screen', 'test_print'])
export type HelpKind = z.infer<typeof HelpKind>

export const HelpTarget = z.object({ kind: HelpKind, id: Id, name: z.string() })
export type HelpTarget = z.infer<typeof HelpTarget>

export const HelpRequest = z.object({
  id: Id,
  kind: HelpKind,
  targetName: z.string(),
  askedBy: z.string(),
  askedAt: IsoDateTime,
})
export type HelpRequest = z.infer<typeof HelpRequest>

export const upkeepApi = {
  helpTargets: endpoint({
    method: 'GET',
    path: '/upkeep/help/targets',
    summary: 'What support may ask to restart or to test',
    access: 'upkeep.view',
    scope: 'branch',
    response: z.object({ asSupport: z.boolean(), targets: z.array(HelpTarget) }),
  }),
  askHelp: endpoint({
    method: 'POST',
    path: '/upkeep/help',
    summary: 'Support asks the venue to allow one restart or test print',
    access: 'upkeep.view',
    scope: 'branch',
    body: z.object({ kind: HelpKind, targetId: Id }),
    response: Ok,
  }),
  pendingHelp: endpoint({
    method: 'GET',
    path: '/upkeep/help/pending',
    summary: 'What support is asking this branch to allow now',
    access: 'session',
    scope: 'branch',
    response: z.array(HelpRequest),
  }),
  answerHelp: endpoint({
    method: 'POST',
    path: '/upkeep/help/:id/answer',
    summary: 'Somebody at the venue allows or refuses what support asks',
    access: 'session',
    scope: 'branch',
    params: IdParams,
    body: z.object({ allow: z.boolean() }),
    response: Ok,
  }),
  uptime: endpoint({
    method: 'GET',
    path: '/upkeep/uptime',
    summary: 'How much of the last 30 days the service was running',
    access: 'public',
    limit: { max: 120, minutes: 5 },
    response: Uptime,
  }),
  supportBundle: endpoint({
    method: 'GET',
    path: '/upkeep/support-bundle',
    summary: 'A file for support: how the server is doing, without personal data',
    access: 'upkeep.view',
    wholeCompany: true,
    response: SupportBundle,
  }),
  health: endpoint({
    method: 'GET',
    path: '/upkeep/health',
    summary: 'How this server, its backups and the venue servers are doing',
    access: 'upkeep.view',
    wholeCompany: true,
    response: Health,
  }),
}
