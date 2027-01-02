import { upkeepApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { supportBundle } from '../application/bundle.ts'
import { health } from '../application/health.ts'
import { answerHelp, askHelp, helpTargets, pendingHelp } from '../application/help.ts'
import { uptime } from '../application/uptime.ts'

export function upkeepRoutes(implement: Implement): void {
  implement.public(upkeepApi.uptime, ({ services }) => uptime(services))
  implement(upkeepApi.helpTargets, (ctx) => helpTargets(ctx))
  implement(upkeepApi.askHelp, (ctx, { body }) => askHelp(ctx, body))
  implement(upkeepApi.pendingHelp, (ctx) => pendingHelp(ctx))
  implement(upkeepApi.answerHelp, (ctx, { params, body }) => answerHelp(ctx, params.id, body.allow))
  implement(upkeepApi.supportBundle, (ctx) => supportBundle(ctx))
  implement(upkeepApi.health, (ctx) => health(ctx))
}
