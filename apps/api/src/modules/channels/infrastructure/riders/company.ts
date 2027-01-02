import type { Connector, Transport } from '../../../../platform/connectors/connector.ts'
import type { Courier } from '../couriers.ts'

export interface CourierCompany extends Connector {
  /** Missing where there is nothing that could be built: see partnerOnly. */
  connect?(values: Record<string, string>, deps: { send: Transport }): Courier
}
