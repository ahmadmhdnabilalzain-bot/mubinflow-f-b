import type { Channel, PrepArea, PrintRoute, PrintUse } from '@mubinflow/contracts'

export interface Routed {
  id: string
  routes: PrintRoute[]
}

export interface About {
  use: PrintUse
  stationId?: string | null
  area?: PrepArea
  channel?: Channel
  tillId?: string | null
}

const allows = <T>(list: readonly T[], value: T | null | undefined) =>
  list.length === 0 || (value !== null && value !== undefined && list.includes(value))

const matches = (route: PrintRoute, about: About) =>
  route.use === about.use &&
  (about.use !== 'kitchen' ||
    (allows(route.stationIds, about.stationId) &&
      allows(route.areas, about.area) &&
      allows(route.channels, about.channel))) &&
  (about.use !== 'receipt' && about.use !== 'report' && about.use !== 'label'
    ? true
    : allows(route.tillIds, about.tillId))

/** The printers something goes to, each with how many copies. */
export function printersFor<P extends Routed>(
  printers: readonly P[],
  about: About,
): { printer: P; copies: number }[] {
  return printers.flatMap((printer) => {
    const copies = Math.max(0, ...printer.routes.filter((r) => matches(r, about)).map((r) => r.copies))
    return copies ? [{ printer, copies }] : []
  })
}

/**
 * Receipts and reports go to one printer: the one set up for that till if there is one, otherwise one that takes them
 * from every till. A dish can go to many, a receipt must not come out of every counter.
 */
export function printerForTill<P extends Routed>(
  printers: readonly P[],
  use: 'receipt' | 'report' | 'label',
  tillId: string | null,
): { printer: P; copies: number } | undefined {
  const found = printersFor(printers, { use, tillId })
  return (
    found.find(({ printer }) =>
      printer.routes.some((r) => r.use === use && tillId && r.tillIds.includes(tillId)),
    ) ?? found[0]
  )
}
