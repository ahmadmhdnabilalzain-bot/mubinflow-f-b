import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDateTime } from '../shared/fields.ts'

/** Public contract of the sync module: endpoints, schemas and types. */

/** One changed row, as the other server should store it. */
export const SyncChange = z.object({
  table: z.string().regex(/^[a-z_]+\.[a-z0-9_]+$/),
  id: Id,
  op: z.enum(['INSERT', 'UPDATE', 'DELETE']),
  version: z.int(),
  node: Id.nullable(),
  data: z.record(z.string(), z.unknown()).nullable(),
})
export type SyncChange = z.infer<typeof SyncChange>

/** An entry in the sender's change log. Everything up to it is meant. */
const Position = z.int().min(0)

export const VenueServer = z.object({
  id: Id,
  branchId: Id,
  name: z.string(),
  /** waiting: code not used yet. copying: first copy under way. live: in charge of the branch. */
  state: z.enum(['waiting', 'copying', 'live']),
  online: z.boolean(),
  lastSeenAt: IsoDateTime.nullable(),
  version: z.string().nullable(),
  /** The venue computer's clock is this far ahead. Wrong clocks mean wrong dates on invoices. */
  clockSkewMs: z.int().nullable(),
  waitingChanges: z.int(),
  lastError: z.string().nullable(),
})
export type VenueServer = z.infer<typeof VenueServer>

/** A value as a person reads it: the screen writes money, dates, words and yes or no the way it does everywhere. */
export const ClashValue = z.object({
  kind: z.enum([
    'none',
    'text',
    'money',
    'unit_cost',
    'percent',
    'number',
    'quantity',
    'date',
    'datetime',
    'yes_no',
    'word',
    'words',
    'gone',
    'file',
  ]),
  value: z.union([z.string(), z.number(), z.boolean()]).nullable(),
  /** For words: each one. */
  items: z.array(z.string()).optional(),
  /** For quantities: what they are counted in. */
  unit: z.enum(['g', 'ml', 'pc']).optional(),
})
export type ClashValue = z.infer<typeof ClashValue>

/** One of the two versions: who made it, where and when. */
export const ClashSide = z.object({
  side: z.enum(['kept', 'dropped']),
  /** The venue server's name. Null: the cloud. */
  venue: z.string().nullable(),
  by: z.string().nullable(),
  at: IsoDateTime.nullable(),
  /** Can be set back with one press. */
  usable: z.boolean(),
})

export const ClashField = z.object({
  column: z.string(),
  kept: ClashValue,
  dropped: ClashValue,
  /** Which of the two the record holds now. Null: neither, it was changed again. */
  now: z.enum(['kept', 'dropped']).nullable(),
})
export type ClashField = z.infer<typeof ClashField>

export const SyncConflict = z.object({
  /** The record's name, as the people of the venue know it. */
  thing: z.string(),
  thingAr: z.string().nullable(),
  fields: z.array(ClashField),
  sides: z.array(ClashSide),
  /** Something that is never shown differs too, such as a password. */
  hidden: z.boolean(),
  id: Id,
  tableName: z.string(),
  rowId: Id,
  /** Null when the record was not accepted at all. */
  kept: z.record(z.string(), z.unknown()).nullable(),
  dropped: z.record(z.string(), z.unknown()).nullable(),
  /** duplicate: the same thing exists here already, for example a person with this email. Stored once that is solved. */
  reason: z.enum(['both_changed', 'other_branch', 'duplicate', 'not_allowed']),
  createdAt: IsoDateTime,
})
export type SyncConflict = z.infer<typeof SyncConflict>

/** What a venue server tells about its own connection. */
export const CloudLink = z.object({
  /** unlinked: a fresh server, or one that works alone. */
  state: z.enum(['unlinked', 'copying', 'live', 'releasing', 'replaced']),
  online: z.boolean(),
  /** Changes made here that the cloud does not have yet. */
  unsent: z.int(),
  lastSeenAt: IsoDateTime.nullable(),
  copied: z.object({ tables: z.int(), of: z.int() }).nullable(),
  lastError: z.string().nullable(),
  isVenueServer: z.boolean(),
  /** A venue server that holds no company yet, or one the cloud no longer knows, so it may be connected. */
  canLink: z.boolean(),
  /** The cloud does not know this server any more, for example after it was put back from an older backup. */
  forgotten: z.boolean().optional(),
  /** The cloud it is connected to, or the one to suggest. */
  cloudUrl: z.string().nullable(),
})
export type CloudLink = z.infer<typeof CloudLink>

export const ConnectVenueInput = z.object({ name: z.string().trim().min(1).max(80) })
export const LinkInput = z.object({
  /** People leave out the https. */
  cloudUrl: z
    .string()
    .trim()
    .transform((v) => (v.includes('://') ? v : `https://${v}`))
    .pipe(z.url({ protocol: /^https?$/, hostname: /^[a-z0-9.-]+$/i, error: 'not_an_address' })),
  code: z
    .string()
    .transform((v) => v.replace(/[\s-]/g, '').toUpperCase())
    .pipe(z.string().length(10, 'ten_letters')),
})
export const TakeBackInput = z.object({
  /** The venue computer is lost or broken. Sales it has not sent are gone, and a new invoice series starts. */
  force: z.boolean().default(false),
})

export const syncApi = {
  listServers: endpoint({
    method: 'GET',
    path: '/sync/servers',
    summary: 'Venue servers of this company and how they are doing',
    access: 'sync.manage',
    wholeCompany: true,
    only: 'cloud',
    response: z.array(VenueServer),
  }),
  connectVenue: endpoint({
    method: 'POST',
    path: '/sync/branches/:branchId/server',
    summary: 'Prepares a server for a branch and gives the code to type on it',
    access: 'sync.manage',
    wholeCompany: true,
    only: 'cloud',
    secret: true,
    params: z.object({ branchId: Id }),
    body: ConnectVenueInput,
    response: z.object({ id: Id, code: z.string(), expiresAt: IsoDateTime }),
  }),
  takeBack: endpoint({
    method: 'POST',
    path: '/sync/branches/:branchId/cloud',
    summary: 'Moves a branch back to the cloud',
    access: 'sync.manage',
    wholeCompany: true,
    only: 'cloud',
    params: z.object({ branchId: Id }),
    body: TakeBackInput,
    response: z.object({ ok: z.literal(true) }),
  }),
  listConflicts: endpoint({
    method: 'GET',
    path: '/sync/conflicts',
    summary: 'Records changed in two places at once, with the version that was not kept',
    access: 'sync.manage',
    wholeCompany: true,
    only: 'cloud',
    response: z.array(SyncConflict),
  }),
  useConflict: endpoint({
    method: 'POST',
    path: '/sync/conflicts/:id/use',
    summary: 'Sets the record to one of the two versions',
    access: 'sync.manage',
    wholeCompany: true,
    only: 'cloud',
    params: z.object({ id: Id }),
    body: z.object({ side: z.enum(['kept', 'dropped']) }),
    response: z.object({ ok: z.literal(true) }),
  }),
  resolveConflict: endpoint({
    method: 'POST',
    path: '/sync/conflicts/:id/resolve',
    summary: 'Marks a conflict as looked at',
    access: 'sync.manage',
    wholeCompany: true,
    only: 'cloud',
    params: z.object({ id: Id }),
    response: z.object({ ok: z.literal(true) }),
  }),

  // On the venue server itself.
  link: endpoint({
    method: 'GET',
    path: '/sync/link',
    summary: 'How this venue server is connected to the cloud',
    access: 'public',
    response: CloudLink,
  }),
  linkToCloud: endpoint({
    method: 'POST',
    path: '/sync/link',
    summary: 'Connects a fresh venue server with the code from the cloud',
    access: 'public',
    secret: true,
    body: LinkInput,
    response: z.object({ companyName: z.string(), branchName: z.string() }),
  }),
}

/** Between two servers. Every call carries the venue server's token, except the first. */
export const ServerHello = z.object({
  nodeId: Id,
  version: z.string().max(60),
  /** Every database change this server has. The cloud must know them all. */
  migrations: z.array(z.string()).max(2_000),
  clock: IsoDateTime,
  /** This server can send back everything it holds when the cloud asks. Older servers do not say. */
  recovers: z.boolean().optional(),
})
export const PairRequest = ServerHello.extend({
  code: z.string().length(10),
  /** Set by a server that was connected before and still holds the records of this branch. */
  holds: z.object({ companyId: Id, branchId: Id }).optional(),
})
export const PairResponse = z.object({
  token: z.string(),
  /** Opens what the company keeps encrypted. Only ever sent here, over the same protected line as the token. */
  companyKey: z.string(),
  peerId: Id,
  cloudNodeId: Id,
  companyId: Id,
  companyName: z.string(),
  branchId: Id,
  branchName: z.string(),
})
export const CopyPage = z.object({
  tables: z.array(z.string()),
  /** Only on the first page: where to start reading changes once the copy is complete. */
  position: Position.nullable(),
  rows: z.array(SyncChange),
  /** Ask again with this. Null: the copy is complete. */
  next: z.string().nullable(),
})
export const PullPage = z.object({
  changes: z.array(SyncChange),
  position: Position,
  more: z.boolean(),
  /** replaced: the cloud took the branch over. Send what is left and stop working. */
  state: z.enum(['copying', 'live', 'releasing', 'replaced']),
  /** The cloud lost records, after a backup was put back. Send everything, then say that this one is done. */
  recover: Id.optional(),
})
/** Records a venue server holds, sent again to a cloud that lost them. */
export const RecoverRequest = z.object({ recover: Id, changes: z.array(SyncChange).max(5_000) })
export const RecoveredRequest = z.object({ recover: Id })
/**
 * A venue asks the cloud for a certificate for its own name under the product's domain, so that phones open it over
 * https with nothing to set up. Without "csr" the cloud only says the name and points it at "address". With one, it
 * proves the name by DNS and returns the certificate. The private key never leaves the venue.
 */
export const CertificateRequest = z.object({
  /** The venue computer's address in its own network. Only such addresses are accepted. */
  address: z.string().regex(/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)[\d.]+$/),
  csr: z.string().max(4_000).optional(),
})
/** name null: this cloud has no domain for venues. */
export const CertificateAnswer = z.object({ name: z.string().nullable(), certificate: z.string().nullable() })
export const PushRequest = z.object({
  /** Where these changes start and end in the sender's log. */
  from: Position,
  to: Position,
  /** How far the sender has the cloud's changes. Tells real conflicts from changes that build on each other. */
  received: Position.nullable(),
  changes: z.array(SyncChange).max(5_000),
})
export const PushResponse = z.object({
  /** How far the cloud has the venue's changes. Differs from `to` when it already had some of them. */
  position: Position,
  /** Files whose content the cloud does not have yet. */
  missingFiles: z.array(Id),
})

/** Messages on the open line between a venue server and the cloud. Records themselves travel by normal requests. */
const Live = z.object({
  topic: z.string(),
  branchId: Id.nullable(),
  id: z.string().optional(),
  guestId: z.string().optional(),
})
export const ToVenue = z.discriminatedUnion('t', [
  z.object({ t: z.literal('changes') }),
  z.object({ t: z.literal('live'), messages: z.array(Live) }),
  z.object({
    t: z.literal('request'),
    id: z.string(),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
    url: z.string().startsWith('/api/'),
    headers: z.record(z.string(), z.string()),
    body: z.unknown(),
    /** Who the cloud signed in. */
    session: z.object({
      id: z.string(),
      companyId: Id,
      kind: z.enum(['user', 'guest', 'device', 'operator']),
      subjectId: z.string(),
      deviceId: z.string().nullable(),
      data: z.record(z.string(), z.unknown()),
    }),
  }),
  z.object({ t: z.literal('release'), id: z.string() }),
])
export type ToVenue = z.infer<typeof ToVenue>
export const ToCloud = z.discriminatedUnion('t', [
  z.object({ t: z.literal('live'), messages: z.array(Live) }),
  z.object({
    t: z.literal('answer'),
    id: z.string(),
    status: z.int(),
    contentType: z.string().nullable(),
    body: z.string(),
  }),
])
export type ToCloud = z.infer<typeof ToCloud>
