import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDateTime } from '../shared/fields.ts'

/** Public contract of the upkeep module: endpoints, schemas and types. */

export const RunKind = z.enum(['backup', 'restore_test', 'copy', 'update', 'certificate'])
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
})
export type Uptime = z.infer<typeof Uptime>

export const upkeepApi = {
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
