import { type CloudLink, syncApi } from '@mubinflow/contracts'
import type { Ctx } from '../../platform/context.ts'
import type { AppModule } from '../../platform/module.ts'
import type { Services } from '../../platform/services.ts'
import { venueServers as allVenueServers } from './application/about.ts'
import { listConflicts, useConflict } from './application/clashes.ts'
import { linkToCloud } from './application/link.ts'
import { connectVenue, listServers, resolveConflict, takeBack } from './application/servers.ts'
import { nodeRoutes } from './http/node-routes.ts'
import { trimChangeLog } from './infrastructure/change-log.ts'
import { CloudLine } from './infrastructure/cloud-line.ts'
import { forwardingGate } from './infrastructure/forward-gate.ts'
import { VenueConnections } from './infrastructure/venue-connections.ts'

/** The only file other modules may import from sync. */
export { type LinkedBranch, linkedBranch, type VenueServerInfo } from './application/about.ts'
export { readCompany, writeCompany } from './application/move.ts'
export { silentVenues, venuesSeen } from './application/seen.ts'

/** The venue servers of this company, with whether each has its line to the cloud open. */
export const venueServers = (ctx: Ctx) =>
  allVenueServers(ctx, (id) => connectionsOf.get(ctx.services)?.isOnline(id) ?? false)

export { setVenueDns, type VenueDns } from './application/venue-certificates.ts'

/** How a venue server's line to the cloud stands, as its own pages see it. */
export const venueLink = async (services: Services, inside?: Ctx): Promise<CloudLink> =>
  (await lineOf.get(services)?.about(inside)) ?? NOT_LINKED

/** A venue's own server whose line to the cloud is down. Reads nothing: guests' phones ask all the time. */
export const lineIsDown = (services: Services): boolean => lineOf.get(services)?.online === false

/** Each running server has its own connections. */
const connectionsOf = new WeakMap<Services, VenueConnections>()
const lineOf = new WeakMap<Services, CloudLine>()

function connections(services: Services): VenueConnections {
  const existing = connectionsOf.get(services) ?? new VenueConnections(services)
  connectionsOf.set(services, existing)
  return existing
}

const NOT_LINKED: CloudLink = {
  state: 'unlinked',
  online: false,
  unsent: 0,
  lastSeenAt: null,
  copied: null,
  lastError: null,
  isVenueServer: false,
  canLink: false,
  cloudUrl: null,
}

export const syncModule: AppModule = {
  name: 'sync',
  routes(implement) {
    implement(syncApi.listServers, (ctx) => listServers(ctx, connections(ctx.services)))
    implement(syncApi.connectVenue, (ctx, { params, body }) => connectVenue(ctx, params.branchId, body))
    implement(syncApi.takeBack, (ctx, { params, body }) =>
      takeBack(ctx, connections(ctx.services), params.branchId, body),
    )
    implement(syncApi.listConflicts, listConflicts)
    implement(syncApi.useConflict, (ctx, { params, body }) => useConflict(ctx, params.id, body.side))
    implement(syncApi.resolveConflict, (ctx, { params }) => resolveConflict(ctx, params.id))
    implement.public(syncApi.link, ({ services }) => venueLink(services))
    implement.public(syncApi.linkToCloud, ({ services }, { body }) =>
      linkToCloud(services, lineOf.get(services), body),
    )
  },
  rawRoutes(app, services) {
    const { nodeKind, primaryUrl } = services.config
    if (nodeKind === 'cloud' && primaryUrl) {
      services.gate = forwardingGate(primaryUrl)
    } else if (nodeKind === 'cloud') {
      const open = connections(services)
      services.gate = open.gate
      nodeRoutes(app, services, open)
    } else {
      const line = new CloudLine(services, app)
      lineOf.set(services, line)
      services.gate = line.gate
      services.guestUrl = () => line.cloudUrl ?? services.config.publicUrl
    }
  },
  schedules: [
    {
      name: 'sync.trim_log',
      every: { hour: true },
      each: 'server',
      run: (ctx) => trimChangeLog(ctx.tx, ctx.companyId),
    },
  ],
  async start(services) {
    const open = connectionsOf.get(services)
    open?.start()
    const line = lineOf.get(services)
    await line?.start()
    return async () => {
      open?.stop()
      await line?.stop()
    }
  },
}
