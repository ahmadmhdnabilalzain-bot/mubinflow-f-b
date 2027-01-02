import type { Connector, Transport } from '../../../../platform/connectors/connector.ts'
import type { DeliveryApp } from '../apps.ts'

/** One way orders of delivery apps can arrive by themselves: an app itself, or a middleman that carries several. */
export interface DeliveryCompany extends Connector {
  /** Missing where there is nothing that could be built: see partnerOnly. */
  connect?(values: Record<string, string>, deps: { send: Transport; now: Date }): DeliveryApp
}
