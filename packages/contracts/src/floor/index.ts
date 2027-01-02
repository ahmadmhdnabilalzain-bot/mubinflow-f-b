import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, Name, Ok, OptionalText } from '../shared/fields.ts'

/** Public contract of the floor module: endpoints, schemas and types. */

export const TableKind = z.enum(['table', 'bar_seat', 'vip', 'sunbed', 'room'])
export type TableKind = z.infer<typeof TableKind>
export const TableShape = z.enum(['square', 'round', 'rectangle'])
export type TableShape = z.infer<typeof TableShape>

/**
 * What a guest can look for when picking a table. "phone_only" tables are not sold on the booking page: the page says
 * to call.
 */
export const TableFeature = z.enum(['accessible', 'view', 'bar', 'phone_only'])
export type TableFeature = z.infer<typeof TableFeature>

export const FloorTable = z.object({
  id: Id,
  branchId: Id,
  areaId: Id,
  areaName: z.string(),
  areaNameAr: z.string().nullable(),
  name: z.string(),
  seats: z.int(),
  minSeats: z.int(),
  kind: TableKind,
  smoking: z.boolean(),
  /** Can be pushed together with these. */
  combinesWith: z.array(Id),
  features: z.array(TableFeature).default([]),
})
export type FloorTable = z.infer<typeof FloorTable>

/** Where a table stands on the plan. Centimetres and degrees. */
export const Placement = z.object({
  x: z.int().min(0).max(5000),
  y: z.int().min(0).max(5000),
  width: z.int().min(40).max(600),
  height: z.int().min(40).max(600),
  rotation: z.int().min(0).max(359),
  shape: TableShape,
})
export type Placement = z.infer<typeof Placement>

export const PlanTable = FloorTable.extend({ outdoor: z.boolean(), ...Placement.shape })
export type PlanTable = z.infer<typeof PlanTable>

/** Things in the room that are not tables. Data only: one component on the screens draws them. */
export const RoomElementKind = z.enum([
  'wall',
  'window',
  'door',
  'bar',
  'stage',
  'pool',
  'stairs',
  'toilets',
  'plant',
])
export type RoomElementKind = z.infer<typeof RoomElementKind>

const Cm = z.int().min(0).max(5000)
const Side = z.int().min(10).max(5000)

export const RoomElement = z.object({
  id: Id,
  kind: RoomElementKind,
  x: Cm,
  y: Cm,
  width: Side,
  height: Side,
  rotation: z.int().min(0).max(359),
})
export type RoomElement = z.infer<typeof RoomElement>

/** A drawing or photo of the floor laid under the plan, to trace. Only staff see it. */
export const RoomBackdrop = z.object({
  fileId: Id,
  x: Cm,
  y: Cm,
  width: Side,
  height: Side,
  opacity: z.int().min(10).max(100),
})
export type RoomBackdrop = z.infer<typeof RoomBackdrop>

/** The real room of one area, in centimetres. Left at null, the plan is as large as what stands on it. */
export const Room = z.object({
  width: z.int().min(200).max(5000).nullable().default(null),
  height: z.int().min(200).max(5000).nullable().default(null),
  elements: z.array(RoomElement).max(600).default([]),
  backdrop: RoomBackdrop.nullable().default(null),
})
export type Room = z.infer<typeof Room>

export const Noise = z.enum(['quiet', 'lively', 'loud'])
export type Noise = z.infer<typeof Noise>

const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

export const FloorArea = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  smoking: z.boolean(),
  outdoor: z.boolean(),
  position: z.int(),
  licensed: z.boolean(),
  /** The hours of the day the sun is on an outdoor area, and how loud it is. Null: not said. */
  sunFrom: z.string().nullable(),
  sunTo: z.string().nullable(),
  noise: Noise.nullable(),
  room: Room,
  /** Goes up with each change of the room, so that two people do not overwrite each other. */
  roomVersion: z.int(),
})
export type FloorArea = z.infer<typeof FloorArea>

export const FloorPlanData = z.object({ areas: z.array(FloorArea), tables: z.array(PlanTable) })
export type FloorPlanData = z.infer<typeof FloorPlanData>

export const AreaInput = z.object({
  name: Name,
  nameAr: OptionalText,
  smoking: z.boolean().default(false),
  outdoor: z.boolean().default(false),
  /** Covered by the liquor licence. */
  licensed: z.boolean().default(false),
  sunFrom: ClockTime.nullable().default(null),
  sunTo: ClockTime.nullable().default(null),
  noise: Noise.nullable().default(null),
})
export type AreaInput = z.infer<typeof AreaInput>

const Seats = z.int().min(1).max(200)
export const QuickSetupInput = z.object({
  areas: z
    .array(
      AreaInput.extend({ kind: TableKind.default('table'), count: z.int().min(1).max(100), seats: Seats }),
    )
    .min(1)
    .max(10),
  /** Made by the screen once for what is asked, so that the same press arriving twice makes the tables once. */
  sendingKey: Id.nullish(),
})
export type QuickSetupInput = z.infer<typeof QuickSetupInput>

export const AddTableInput = z.object({
  areaId: Id,
  kind: TableKind.default('table'),
  seats: Seats.default(4),
})
export const TableInput = z
  .object({
    areaId: Id,
    name: z.string().trim().min(1).max(20),
    seats: Seats,
    minSeats: Seats,
    kind: TableKind,
    combinesWith: z.array(Id).max(20),
    features: z.array(TableFeature).max(4).default([]),
  })
  .refine((t) => t.minSeats <= t.seats, { path: ['minSeats'], message: 'Not more than the seats' })
export type TableInput = z.infer<typeof TableInput>

export const QrCard = z.object({
  tableId: Id,
  name: z.string(),
  /** So that a card says "Room 3" or "Sunbed 12", not "Table". */
  kind: TableKind,
  areaName: z.string(),
  areaNameAr: z.string().nullable(),
  /** The address in the code: <public url>/t/<table code>. */
  url: z.string(),
})
export type QrCard = z.infer<typeof QrCard>

export const PictureSubject = z.enum(['venue', 'area', 'table'])
export type PictureSubject = z.infer<typeof PictureSubject>

const Alt = z.string().trim().min(3).max(200)

export const VenuePicture = z.object({
  id: Id,
  subject: PictureSubject,
  subjectId: Id,
  fileId: Id,
  altEn: z.string(),
  altAr: z.string(),
  position: z.int(),
  /** What is seen from the table, not the table itself. */
  view: z.boolean(),
  /** "made": an illustration by an image model, and said to be one wherever it shows. */
  source: z.enum(['photo', 'made']),
  status: z.enum(['approved', 'waiting']),
})
export type VenuePicture = z.infer<typeof VenuePicture>

export const AddPictureInput = z.object({
  subject: PictureSubject,
  /** The area or table. Left out for the venue itself. */
  subjectId: Id.optional(),
  fileId: Id,
  altEn: Alt,
  altAr: Alt,
  view: z.boolean().default(false),
  /** People can be recognised on it. */
  showsPeople: z.boolean(),
  /** They agreed to being shown. Needed when people can be recognised. */
  consent: z.boolean().default(false),
})
export type AddPictureInput = z.infer<typeof AddPictureInput>

export const SHIFTS = ['morning', 'afternoon', 'evening'] as const
export const FloorShift = z.enum(SHIFTS)
export type FloorShift = z.infer<typeof FloorShift>

export const FloorSectionInput = z.object({ name: Name, tableIds: z.array(Id).max(300) })
export const Sections = z.object({
  sections: z.array(z.object({ id: Id, name: z.string(), tableIds: z.array(Id), userId: Id.nullable() })),
  /** People who can be given a section, and anyone who already has one. */
  staff: z.array(z.object({ id: Id, name: z.string(), nameAr: z.string().nullable(), active: z.boolean() })),
})
export type Sections = z.infer<typeof Sections>
const When = z.object({ day: IsoDate, shift: FloorShift })

export const floorApi = {
  listTables: endpoint({
    method: 'GET',
    path: '/floor/tables',
    summary: 'Tables in use in this branch',
    access: 'session',
    scope: 'branch',
    response: z.array(FloorTable),
  }),
  getPlan: endpoint({
    method: 'GET',
    path: '/floor/plan',
    summary: 'Areas and tables with their place on the floor plan',
    access: 'session',
    scope: 'branch',
    response: FloorPlanData,
  }),
  quickSetup: endpoint({
    method: 'POST',
    path: '/floor/setup',
    summary: 'Create areas with numbered tables in one step',
    access: 'floor.manage',
    scope: 'branch',
    body: QuickSetupInput,
    response: FloorPlanData,
  }),
  saveArea: endpoint({
    method: 'PUT',
    path: '/floor/areas/:id',
    summary: 'Add or change an area',
    access: 'floor.manage',
    scope: 'branch',
    params: IdParams,
    body: AreaInput,
    response: FloorArea,
  }),
  removeArea: endpoint({
    method: 'DELETE',
    path: '/floor/areas/:id',
    summary: 'Remove an area and its tables',
    access: 'floor.manage',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  addTable: endpoint({
    method: 'POST',
    path: '/floor/tables',
    summary: 'Add one table',
    access: 'floor.manage',
    scope: 'branch',
    body: AddTableInput,
    response: PlanTable,
  }),
  saveTable: endpoint({
    method: 'PUT',
    path: '/floor/tables/:id',
    summary: 'Change a table',
    access: 'floor.manage',
    scope: 'branch',
    params: IdParams,
    body: TableInput,
    response: PlanTable,
  }),
  saveLayout: endpoint({
    method: 'PUT',
    path: '/floor/layout',
    summary: 'Save where tables stand',
    access: 'floor.manage',
    scope: 'branch',
    body: z.object({
      tables: z
        .array(Placement.extend({ id: Id }))
        .min(1)
        .max(400),
    }),
    response: Ok,
  }),
  saveRoom: endpoint({
    method: 'PUT',
    path: '/floor/areas/:id/room',
    summary: 'Save the size of a room, what stands in it and the drawing laid under it',
    access: 'floor.manage',
    scope: 'branch',
    params: IdParams,
    body: z.object({ room: Room, version: z.int() }),
    response: z.object({ version: z.int() }),
  }),
  copyTable: endpoint({
    method: 'POST',
    path: '/floor/tables/:id/copy',
    summary: 'Add a table like this one beside it',
    access: 'floor.manage',
    scope: 'branch',
    params: IdParams,
    response: PlanTable,
  }),
  pictures: endpoint({
    method: 'GET',
    path: '/floor/pictures',
    summary: 'Pictures of the venue, its areas and tables',
    access: 'floor.manage',
    scope: 'branch',
    response: z.object({ pictures: z.array(VenuePicture), canMake: z.boolean() }),
  }),
  addPicture: endpoint({
    method: 'POST',
    path: '/floor/pictures',
    summary: 'Add a photo of the venue, an area or a table',
    access: 'floor.manage',
    scope: 'branch',
    body: AddPictureInput,
    response: VenuePicture,
  }),
  savePicture: endpoint({
    method: 'PUT',
    path: '/floor/pictures/:id',
    summary: 'Change what a picture is said to show',
    access: 'floor.manage',
    scope: 'branch',
    params: IdParams,
    body: z.object({ altEn: Alt, altAr: Alt, view: z.boolean() }),
    response: VenuePicture,
  }),
  sortPictures: endpoint({
    method: 'PUT',
    path: '/floor/pictures/order',
    summary: 'Put the pictures of one subject in order',
    access: 'floor.manage',
    scope: 'branch',
    body: z.object({ ids: z.array(Id).min(1).max(100) }),
    response: Ok,
  }),
  removePicture: endpoint({
    method: 'DELETE',
    path: '/floor/pictures/:id',
    summary: 'Take a picture away',
    access: 'floor.manage',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  makeAreaPicture: endpoint({
    method: 'POST',
    path: '/floor/areas/:id/made-picture',
    summary: 'Have an image model make an illustration of an area from its photos and plan',
    access: 'floor.manage',
    scope: 'branch',
    params: IdParams,
    response: VenuePicture,
  }),
  approvePicture: endpoint({
    method: 'POST',
    path: '/floor/pictures/:id/approve',
    summary: 'Show a made picture to guests, after looking at it',
    access: 'floor.manage',
    scope: 'branch',
    params: IdParams,
    response: VenuePicture,
  }),
  removeTable: endpoint({
    method: 'DELETE',
    path: '/floor/tables/:id',
    summary: 'Remove a table',
    access: 'floor.manage',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  qrCards: endpoint({
    method: 'GET',
    path: '/floor/qr-cards',
    summary: 'The address behind every table code, for printing',
    access: 'floor.manage',
    scope: 'branch',
    response: z.array(QrCard),
  }),
  replaceCode: endpoint({
    method: 'POST',
    path: '/floor/tables/:id/code',
    summary: 'Give a table a new code. Printed cards with the old one stop working',
    access: 'floor.manage',
    scope: 'branch',
    params: IdParams,
    /** endVisits: phones that scanned the old card can do nothing more. A bill stays for the next scan. */
    body: z.object({ endVisits: z.boolean().default(true) }).default({ endVisits: true }),
    response: QrCard,
  }),
  getSections: endpoint({
    method: 'GET',
    path: '/floor/sections',
    summary: 'Waiter sections for a day and shift',
    access: 'session',
    scope: 'branch',
    query: When,
    response: Sections,
  }),
  saveSection: endpoint({
    method: 'PUT',
    path: '/floor/sections/:id',
    summary: 'Add or change a section',
    access: 'floor.assign_sections',
    scope: 'branch',
    params: IdParams,
    body: FloorSectionInput,
    response: Ok,
  }),
  removeSection: endpoint({
    method: 'DELETE',
    path: '/floor/sections/:id',
    summary: 'Remove a section',
    access: 'floor.assign_sections',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  assignSection: endpoint({
    method: 'PUT',
    path: '/floor/sections/:id/waiter',
    summary: 'Give a section to a waiter for a day and shift',
    access: 'floor.assign_sections',
    scope: 'branch',
    params: IdParams,
    body: When.extend({ userId: Id.nullable() }),
    response: Ok,
  }),
  repeatSections: endpoint({
    method: 'POST',
    path: '/floor/sections/repeat',
    summary: 'Use the waiters of the last time this shift was planned',
    access: 'floor.assign_sections',
    scope: 'branch',
    body: When,
    response: z.object({ filled: z.int() }),
  }),
}
