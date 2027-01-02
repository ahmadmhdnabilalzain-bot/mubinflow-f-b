import type { ImportInput, ImportRowResult, Permission } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../../platform/context.ts'
import { AppError } from '../../../../platform/errors.ts'

export type Input = z.output<typeof ImportInput>
export type Cells = Record<string, string>

/** One thing an import made or changed, with what is needed to take it back. */
export interface Written {
  what: string
  recordId: string
  name: string
  action: 'created' | 'updated'
  data?: Record<string, unknown>
}

export interface Imported {
  rows: ImportRowResult[]
  written: Written[]
}

export interface Change extends Required<Written> {}

/** removed or restored: taken back. used or changed: left, because of what happened to it since. */
export type Undone = 'removed' | 'restored' | 'used' | 'changed'

export interface Importer {
  /** Bringing this in takes the same right as typing it in. */
  permission: Permission
  run(ctx: Ctx, input: Input): Promise<Imported>
  undo(ctx: Ctx, change: Change): Promise<Undone>
}

export interface Problem {
  field: string | null
  code: string
}

/** A row that cannot be used, for a reason the person can put right. */
export class BadRow extends Error {
  readonly problems: Problem[]
  constructor(...problems: Problem[]) {
    super(problems.map((p) => p.code).join())
    this.problems = problems
  }
}

export const bad = (field: string | null, code: string) => new BadRow({ field, code })

/** What a failure of one row means to the person who made the file. Anything unexpected is thrown on. */
export function problemsOf(error: unknown): Problem[] {
  if (error instanceof BadRow) return error.problems
  if (error instanceof z.ZodError) {
    return error.issues.map((i) => ({ field: String(i.path[0] ?? '') || null, code: 'not_valid' }))
  }
  if (error instanceof AppError && error.status !== 403) return [{ field: null, code: error.code }]
  throw error
}

/**
 * Works through the file a row at a time. A row that fails leaves nothing behind and the others still go in.
 * The caller decides afterwards whether any of it stays.
 */
export async function eachRow(
  ctx: Ctx,
  input: Input,
  nameOf: (cells: Cells) => string,
  work: (cells: Cells, row: number) => Promise<'create' | 'update'>,
): Promise<ImportRowResult[]> {
  const results: ImportRowResult[] = []
  for (const [index, cells] of input.rows.entries()) {
    const about = { row: index + 1, name: nameOf(cells).trim() }
    await sql`savepoint setup_row`.execute(ctx.tx)
    try {
      const action = await work(cells, index + 1)
      await sql`release savepoint setup_row`.execute(ctx.tx)
      results.push({ ...about, action, problems: [] })
    } catch (error) {
      const problems = problemsOf(error)
      await sql`rollback to savepoint setup_row`.execute(ctx.tx)
      results.push({ ...about, action: 'skip', problems })
    }
  }
  return results
}

/** Refuses the second row that means the same thing as an earlier one. */
export function onceEach(field: string) {
  const seen = new Set<string>()
  return (key: string) => {
    if (seen.has(key)) throw bad(field, 'twice_in_file')
    seen.add(key)
  }
}
