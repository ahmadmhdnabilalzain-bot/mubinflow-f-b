/**
 * Making a demo moves a clock through past weeks and runs the timed jobs, so it happens in a process of its own and
 * only where the installation says it holds nothing but demos (MF_DEMO=1).
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { DEMO_KINDS, type DemoKind, type DemoVenues, demoEmail } from '@mubinflow/contracts'
import { conflict } from '../../../platform/errors.ts'
import { accountsThere } from '../../identity/index.ts'
import type { StaffCtx } from './staff-context.ts'

const CLI = path.resolve(import.meta.dirname, '../../../cli.ts')

let making: DemoKind | null = null
let failed: DemoKind | null = null

/** Starts the seed and says how it ended. Tests put their own in its place. */
export type Maker = (kind: DemoKind, done: (ok: boolean) => void) => void
const seedInItsOwnProcess: Maker = (kind, done) => {
  const child = spawn(process.execPath, [CLI, 'seed', kind], { stdio: 'inherit', env: process.env })
  child.on('error', () => done(false))
  child.on('exit', (code) => done(code === 0))
}
let maker = seedInItsOwnProcess
export const setDemoMaker = (next: Maker | null) => {
  maker = next ?? seedInItsOwnProcess
  making = null
  failed = null
}

export async function demos(ctx: StaffCtx): Promise<DemoVenues> {
  ctx.requireSeller('business')
  const there = await accountsThere(ctx.services.side, DEMO_KINDS.map(demoEmail))
  return {
    allowed: ctx.services.config.demoSite,
    making,
    failed,
    venues: DEMO_KINDS.map((kind) => ({ kind, email: demoEmail(kind), made: there.has(demoEmail(kind)) })),
  }
}

export async function makeDemo(ctx: StaffCtx, kind: DemoKind): Promise<{ ok: true }> {
  ctx.requireSeller('business')
  if (!ctx.services.config.demoSite) {
    throw conflict('not_a_demo_site', 'Demo venues are made only on an installation kept for demos')
  }
  if (making) throw conflict('demo_being_made', 'Wait for the one being made')
  making = kind
  failed = null
  await ctx.log('demo_made', { details: { kind } })
  maker(kind, (ok) => {
    making = null
    failed = ok ? null : kind
  })
  return { ok: true }
}
