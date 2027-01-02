import type { ImportInput, ImportKind, ImportOutcome, ImportRun, UndoResult } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { guestImporter } from './importers/guests.ts'
import { ingredientImporter } from './importers/ingredients.ts'
import { menuImporter } from './importers/menu.ts'
import { recipeImporter } from './importers/recipes.ts'
import { staffImporter } from './importers/staff.ts'
import { supplierImporter } from './importers/suppliers.ts'
import type { Change, Importer } from './importers/types.ts'
import { giftCardImporter, pointsImporter } from './importers/value.ts'

const IMPORTERS: Record<ImportKind, Importer> = {
  menu: menuImporter,
  suppliers: supplierImporter,
  ingredients: ingredientImporter,
  recipes: recipeImporter,
  guests: guestImporter,
  gift_cards: giftCardImporter,
  points: pointsImporter,
  staff: staffImporter,
}

/** Only staff belong to a branch. Everything else a file holds is shared by all of them. */
async function mayImport(ctx: Ctx, kind: ImportKind): Promise<void> {
  const { permission } = IMPORTERS[kind]
  if (kind === 'staff') ctx.require(permission)
  else await ctx.requireEverywhere(permission)
}

/** One import or undo at a time: two at once could both think a record is new. */
const lockImports = (ctx: Ctx) => ctx.lock('setup.import')

/**
 * Takes in a file, or only checks it. Checking does the same work and then throws it away, so what it says is what
 * would happen.
 */
export async function runImport(ctx: Ctx, input: z.output<typeof ImportInput>): Promise<ImportOutcome> {
  const importer = IMPORTERS[input.kind]
  await mayImport(ctx, input.kind)
  await lockImports(ctx)
  await sql`savepoint setup_import`.execute(ctx.tx)
  const { rows, written } = await importer.run(ctx, input)
  if (!input.apply || written.length === 0) {
    await sql`rollback to savepoint setup_import`.execute(ctx.tx)
    return { applied: input.apply, runId: null, rows }
  }
  await sql`release savepoint setup_import`.execute(ctx.tx)
  const runId = ctx.newId()
  const done = (action: 'create' | 'update') => rows.filter((r) => r.action === action).length
  await ctx.tx
    .insertInto('setup.importRun')
    .values({
      id: runId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      kind: input.kind,
      source: input.fileName,
      at: ctx.now.toISOString(),
      byName: ctx.actor.name,
      created: done('create'),
      updated: done('update'),
    })
    .execute()
  await ctx.tx
    .insertInto('setup.importChange')
    .values(
      written.map((w, position) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        runId,
        position,
        what: w.what,
        recordId: w.recordId,
        name: w.name,
        action: w.action,
        data: json(w.data ?? {}),
      })),
    )
    .execute()
  await ctx.audit('setup.imported', {
    entity: 'import',
    entityId: runId,
    details: { kind: input.kind, created: done('create'), updated: done('update') },
  })
  await ctx.live('setup')
  return { applied: true, runId, rows }
}

export async function listImports(ctx: Ctx): Promise<ImportRun[]> {
  const rows = await ctx.tx
    .selectFrom('setup.importRun')
    .select(['id', 'kind', 'source', 'at', 'byName as by', 'created', 'updated', 'undoneAt'])
    .where('branchId', '=', ctx.branch)
    .orderBy('at', 'desc')
    .orderBy('id', 'desc')
    .limit(100)
    .execute()
  return rows.map((r) => ({ ...r, kind: r.kind as ImportKind }))
}

/** Takes back everything an import did, newest first. What has been used since stays, and is named. */
export async function undoImport(ctx: Ctx, runId: string): Promise<UndoResult> {
  await lockImports(ctx)
  const run = await ctx.tx
    .selectFrom('setup.importRun')
    .selectAll()
    .where('id', '=', runId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!run) throw notFound('Import')
  if (run.undoneAt) throw conflict('already_undone', 'This import was already undone')
  const importer = IMPORTERS[run.kind as ImportKind]
  await mayImport(ctx, run.kind as ImportKind)
  const changes = await ctx.tx
    .selectFrom('setup.importChange')
    .select(['what', 'recordId', 'name', 'action', 'data'])
    .where('runId', '=', runId)
    .orderBy('position', 'desc')
    .execute()
  const result: UndoResult = { removed: 0, restored: 0, kept: [] }
  for (const change of changes) {
    const outcome = await importer.undo(ctx, change as Change)
    // A menu made to hold the dishes is not something the person brought in.
    if (change.what === 'menu' || change.what === 'group') {
      if (outcome === 'used') result.kept.push({ name: change.name, reason: 'used' })
      continue
    }
    // The sign-in of the same person is counted already.
    if (outcome === 'removed' && (change.data as { withSignIn?: boolean }).withSignIn) continue
    if (outcome === 'removed') result.removed += 1
    else if (outcome === 'restored') result.restored += 1
    else result.kept.push({ name: change.name, reason: outcome })
  }
  await ctx.tx
    .updateTable('setup.importRun')
    .set({ undoneAt: ctx.now.toISOString(), undoneBy: ctx.actor.name })
    .where('id', '=', runId)
    .execute()
  await ctx.audit('setup.import_undone', {
    entity: 'import',
    entityId: runId,
    details: { kind: run.kind, removed: result.removed, restored: result.restored, kept: result.kept.length },
  })
  await ctx.live('setup')
  return result
}
