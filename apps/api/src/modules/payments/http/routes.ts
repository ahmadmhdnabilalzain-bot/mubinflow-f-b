import { paymentsApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { gatewaySettings, saveGateway } from '../application/account.ts'

export function paymentsRoutes(implement: Implement): void {
  const api = paymentsApi

  implement(api.gateway, (ctx) => gatewaySettings(ctx))
  implement(api.saveGateway, (ctx, { body }) => saveGateway(ctx, body))
}
