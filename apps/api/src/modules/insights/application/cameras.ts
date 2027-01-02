/**
 * From a cancelled item, a refund, an opened drawer or a cash difference to the venue's own cameras at that minute.
 * Its own right, and every opening is written in the activity log. No picture passes through us.
 */
import { type CameraEvent, CameraSettings } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { cameraLink, patternProblem } from '../domain/camera-link.ts'

const KEY = 'insights.cameras'
const NONE: CameraSettings = { cameras: [], minutesBefore: 2, minutesAfter: 3 }

export const cameraSettings = (ctx: Ctx) => ctx.setting(KEY, CameraSettings, NONE)

export async function saveCameraSettings(ctx: Ctx, settings: CameraSettings): Promise<void> {
  for (const camera of settings.cameras) {
    const problem = patternProblem(camera.pattern)
    if (problem) throw invalid(`camera_${problem}`, 'This camera address cannot be used')
  }
  await ctx.saveSetting(KEY, settings)
  await ctx.audit('insights.cameras_saved', { details: { count: settings.cameras.length } })
}

/** Whether there is any camera at all, so that screens show the button only where it works. */
export async function camerasHere(ctx: Ctx): Promise<{ count: number }> {
  return { count: (await cameraSettings(ctx)).cameras.length }
}

/** The branch and minute of an event: from our own record where there is one. */
async function eventOf(ctx: Ctx, event: CameraEvent): Promise<{ branchId: string; at: string }> {
  if (event.about === 'void' || event.about === 'refund') {
    const row = await (event.about === 'void'
      ? ctx.tx.selectFrom('insights.void').select(['branchId', 'at']).where('id', '=', event.ref)
      : ctx.tx.selectFrom('insights.sale').select(['branchId', 'issuedAt as at']).where('id', '=', event.ref)
    ).executeTakeFirst()
    if (!row) throw notFound('Event')
    return row
  }
  if (!event.branchId || !event.at) throw notFound('Event')
  return { branchId: event.branchId, at: event.at }
}

export async function openCameras(
  ctx: Ctx,
  event: CameraEvent,
): Promise<{ links: { name: string; url: string }[] }> {
  const { branchId, at } = await eventOf(ctx, event)
  const here = ctx.inBranch(branchId)
  here.require('insights.cameras')
  const { cameras, minutesBefore, minutesAfter } = await cameraSettings(here)
  if (cameras.length === 0) throw invalid('no_camera', 'No camera is set up for this branch')
  await here.audit('insights.camera_opened', {
    entity: 'camera_event',
    entityId: event.ref,
    details: { about: event.about, at: new Date(at).toISOString() },
  })
  return {
    links: cameras.map((camera) => ({
      name: camera.name,
      url: cameraLink(camera.pattern, new Date(at), minutesBefore, minutesAfter),
    })),
  }
}
