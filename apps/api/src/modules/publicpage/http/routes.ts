import { publicPageApi as api } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import { countVisit, pageSettings, savePage, showPage } from '../application/pages.ts'

export function publicPageRoutes(implement: Implement): void {
  implement.public(api.show, (ctx, { params }) => showPage(ctx, params.slug))
  implement.public(api.visit, (ctx, { params, body }) => countVisit(ctx, params.slug, body))
  implement(api.settings, (ctx, { params }) => pageSettings(ctx, params.branchId))
  implement(api.save, (ctx, { params, body }) => savePage(ctx, params.branchId, body))
}
