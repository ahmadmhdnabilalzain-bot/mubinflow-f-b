import type { AppModule } from '../../platform/module.ts'
import { floorRoutes } from './http/routes.ts'

/** The only file other modules may import from floor. */
export { type QrTable, tableByQrToken } from './application/qr.ts'
export { getFloorPlan, listTables, tablesOutsideLicence } from './application/tables.ts'

export const floorModule: AppModule = { name: 'floor', routes: floorRoutes }
