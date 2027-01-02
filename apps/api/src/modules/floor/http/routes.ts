import { floorApi } from '@mubinflow/contracts'
import type { Implement } from '../../../platform/http.ts'
import {
  addTable,
  copyTable,
  quickSetup,
  removeArea,
  removeTable,
  saveArea,
  saveLayout,
  saveRoom,
  saveTable,
} from '../application/editing.ts'
import {
  addPicture,
  approvePicture,
  makeAreaPicture,
  pictures,
  removePicture,
  savePicture,
  sortPictures,
} from '../application/pictures.ts'
import { qrCards, replaceCode } from '../application/qr.ts'
import {
  assignSection,
  getSections,
  removeSection,
  repeatSections,
  saveSection,
} from '../application/sections.ts'
import { getFloorPlan, listTables } from '../application/tables.ts'

export function floorRoutes(implement: Implement): void {
  implement(floorApi.listTables, listTables)
  implement(floorApi.getPlan, getFloorPlan)
  implement(floorApi.quickSetup, (ctx, { body }) => quickSetup(ctx, body))
  implement(floorApi.saveArea, (ctx, { params, body }) => saveArea(ctx, params.id, body))
  implement(floorApi.removeArea, (ctx, { params }) => removeArea(ctx, params.id))
  implement(floorApi.addTable, (ctx, { body }) => addTable(ctx, body))
  implement(floorApi.saveTable, (ctx, { params, body }) => saveTable(ctx, params.id, body))
  implement(floorApi.saveLayout, (ctx, { body }) => saveLayout(ctx, body))
  implement(floorApi.saveRoom, (ctx, { params, body }) => saveRoom(ctx, params.id, body))
  implement(floorApi.copyTable, (ctx, { params }) => copyTable(ctx, params.id))
  implement(floorApi.pictures, pictures)
  implement(floorApi.addPicture, (ctx, { body }) => addPicture(ctx, body))
  implement(floorApi.sortPictures, (ctx, { body }) => sortPictures(ctx, body))
  implement(floorApi.savePicture, (ctx, { params, body }) => savePicture(ctx, params.id, body))
  implement(floorApi.removePicture, (ctx, { params }) => removePicture(ctx, params.id))
  implement(floorApi.makeAreaPicture, (ctx, { params }) => makeAreaPicture(ctx, params.id))
  implement(floorApi.approvePicture, (ctx, { params }) => approvePicture(ctx, params.id))
  implement(floorApi.removeTable, (ctx, { params }) => removeTable(ctx, params.id))
  implement(floorApi.qrCards, qrCards)
  implement(floorApi.replaceCode, (ctx, { params, body }) => replaceCode(ctx, params.id, body.endVisits))
  implement(floorApi.getSections, (ctx, { query }) => getSections(ctx, query))
  implement(floorApi.saveSection, (ctx, { params, body }) => saveSection(ctx, params.id, body))
  implement(floorApi.removeSection, (ctx, { params }) => removeSection(ctx, params.id))
  implement(floorApi.assignSection, (ctx, { params, body }) => assignSection(ctx, params.id, body))
  implement(floorApi.repeatSections, (ctx, { body }) => repeatSections(ctx, body))
}
