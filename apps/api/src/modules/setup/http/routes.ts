import { setupApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { assertTellApart, createUser } from '../../identity/index.ts'
import { makeDoorItems } from '../application/door-items.ts'
import { listImports, runImport, undoImport } from '../application/imports.ts'
import { oldTillDays, saveOldTill } from '../application/old-till.ts'
import { publishSample, sampleFor, takeSample } from '../application/sample.ts'
import { goLive, markCheck, markStep, setupStatus } from '../application/status.ts'

export function setupRoutes(implement: Implement): void {
  const api = setupApi
  implement(api.addPerson, async (ctx, { body }) => {
    await assertTellApart(ctx, body)
    return createUser(ctx, body)
  })
  implement(api.status, (ctx) => setupStatus(ctx))
  implement(api.makeDoorItems, async (ctx) => {
    await makeDoorItems(ctx)
    return setupStatus(ctx)
  })
  implement(api.markStep, (ctx, { params, body }) => markStep(ctx, params.key, body.mark))
  implement(api.markCheck, (ctx, { params, body }) => markCheck(ctx, params.key, body.done))
  implement(api.goLive, (ctx) => goLive(ctx))
  implement(api.sampleDishes, (ctx) => sampleFor(ctx))
  implement(api.takeSample, async (ctx) => {
    await takeSample(ctx)
    return setupStatus(ctx)
  })
  implement(api.publishSample, async (ctx) => {
    await publishSample(ctx)
    return setupStatus(ctx)
  })
  implement(api.runImport, (ctx, { body }) => runImport(ctx, body))
  implement(api.listImports, (ctx) => listImports(ctx))
  implement(api.undoImport, (ctx, { params }) => undoImport(ctx, params.id))
  implement(api.oldTill, (ctx) => oldTillDays(ctx))
  implement(api.saveOldTill, async (ctx, { params, body }) => {
    await saveOldTill(ctx, params.day, body)
    return { ok: true as const }
  })
}
