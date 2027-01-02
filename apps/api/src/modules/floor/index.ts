import type { AppModule } from '../../platform/module.ts'
import { floorRoutes } from './http/routes.ts'

/** The only file other modules may import from floor. */
export { guestPictures } from './application/pictures.ts'
export { type QrTable, tableByQrToken } from './application/qr.ts'
export { getFloorPlan, listTables, tablesOutsideLicence } from './application/tables.ts'
export { visitsEndedAt } from './application/visits.ts'
export { type RoomPictureMaker, setRoomPictureMaker } from './infrastructure/room-picture-maker.ts'

export const floorModule: AppModule = { name: 'floor', routes: floorRoutes }
