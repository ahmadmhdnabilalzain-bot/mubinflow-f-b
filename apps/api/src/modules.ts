import { aiModule } from './modules/ai/index.ts'
import { catalogModule } from './modules/catalog/index.ts'
import { channelsModule } from './modules/channels/index.ts'
import { complianceModule } from './modules/compliance/index.ts'
import { dealroomModule } from './modules/dealroom/index.ts'
import { devicesModule } from './modules/devices/index.ts'
import { floorModule } from './modules/floor/index.ts'
import { guestAccountModule } from './modules/guestaccount/index.ts'
import { guestsModule } from './modules/guests/index.ts'
import { identityModule } from './modules/identity/index.ts'
import { inboxModule } from './modules/inbox/index.ts'
import { insightsModule } from './modules/insights/index.ts'
import { integrationsModule } from './modules/integrations/index.ts'
import { ledgerModule } from './modules/ledger/index.ts'
import { libraryModule } from './modules/library/index.ts'
import { nightlifeModule } from './modules/nightlife/module.ts'
import { operatorModule } from './modules/operator/index.ts'
import { orderingModule } from './modules/ordering/index.ts'
import { paymentsModule } from './modules/payments/index.ts'
import { peopleModule } from './modules/people/index.ts'
import { publicPageModule } from './modules/publicpage/index.ts'
import { purchasingModule } from './modules/purchasing/index.ts'
import { reservationsModule } from './modules/reservations/module.ts'
import { segmentsModule } from './modules/segments/index.ts'
import { setupModule } from './modules/setup/index.ts'
import { stockModule } from './modules/stock/index.ts'
import { syncModule } from './modules/sync/index.ts'
import { taxModule } from './modules/tax/index.ts'
import { upkeepModule } from './modules/upkeep/index.ts'
import type { AppModule } from './platform/module.ts'
import { noticesModule } from './platform/notices/module.ts'

export const modules: AppModule[] = [
  identityModule,
  aiModule,
  catalogModule,
  floorModule,
  orderingModule,
  paymentsModule,
  taxModule,
  guestsModule,
  reservationsModule,
  inboxModule,
  stockModule,
  purchasingModule,
  ledgerModule,
  libraryModule,
  peopleModule,
  complianceModule,
  channelsModule,
  nightlifeModule,
  insightsModule,
  operatorModule,
  segmentsModule,
  syncModule,
  devicesModule,
  setupModule,
  upkeepModule,
  integrationsModule,
  noticesModule,
  publicPageModule,
  guestAccountModule,
  dealroomModule,
]
