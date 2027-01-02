import { aiApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { aiState, save, saveKey } from '../application/settings.ts'

export function aiRoutes(implement: Implement): void {
  implement(aiApi.state, (ctx) => aiState(ctx))
  implement(aiApi.save, (ctx, { body }) => save(ctx, body))
  implement(aiApi.saveKey, (ctx, { body }) => saveKey(ctx, body.provider, body.apiKey))
}
