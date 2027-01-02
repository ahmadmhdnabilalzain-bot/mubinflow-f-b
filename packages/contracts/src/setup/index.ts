import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Ok } from '../shared/fields.ts'

/** Public contract of the setup module: the guide for a new venue, imports from files, and going live. */

export const STEP_KEYS = [
  'business',
  'hours',
  'charges',
  'tables',
  'kitchen',
  'menu',
  'extras',
  'night',
  'team',
  'tills',
  'connections',
  'licences',
  'stock',
  'practice',
] as const
export const StepKey = z.enum(STEP_KEYS)
export type StepKey = z.infer<typeof StepKey>

export const SetupStep = z.object({
  key: StepKey,
  /** not_needed: nothing to do for this kind of venue. skipped: left for later on purpose. */
  state: z.enum(['todo', 'done', 'skipped', 'not_needed']),
  /** Selling cannot start without it. */
  needed: z.boolean(),
  /** How many of the thing there are, where that says something: tables, dishes, people with a PIN. */
  count: z.int().nullable(),
})
export type SetupStep = z.infer<typeof SetupStep>

/** What only a person can tick off before going live. */
export const CHECK_KEYS = ['prices', 'printer', 'float', 'table_codes', 'staff_trained', 'payment'] as const
export const CheckKey = z.enum(CHECK_KEYS)
export type CheckKey = z.infer<typeof CheckKey>

export const SetupStatus = z.object({
  steps: z.array(SetupStep),
  /** The needed steps that are still to do. */
  missing: z.array(StepKey),
  checks: z.array(z.object({ key: CheckKey, done: z.boolean() })),
  liveAt: IsoDateTime.nullable(),
  /** A sample menu that is still there, and can be published or thrown away. */
  sample: z
    .object({ runId: Id, menuId: Id, published: z.boolean(), type: z.string(), items: z.int() })
    .nullable(),
})
export type SetupStatus = z.infer<typeof SetupStatus>

export const SampleDish = z.object({
  section: z.string(),
  sectionAr: z.string(),
  name: z.string(),
  nameAr: z.string(),
  priceFils: z.int(),
  /** What such a dish usually holds. The venue's own recipe decides. */
  allergens: z.array(z.string()),
  containsAlcohol: z.boolean(),
})
export type SampleDish = z.infer<typeof SampleDish>

export const IMPORT_KINDS = [
  'menu',
  'suppliers',
  'ingredients',
  'recipes',
  'guests',
  'gift_cards',
  'points',
  'staff',
] as const
export const ImportKind = z.enum(IMPORT_KINDS)
export type ImportKind = z.infer<typeof ImportKind>

export interface ImportColumn {
  key: string
  /** A row cannot be used without it. */
  required?: boolean
}

/** The columns of each kind of file, in the order they are offered. */
export const IMPORT_COLUMNS: Record<ImportKind, readonly ImportColumn[]> = {
  menu: [
    { key: 'section' },
    { key: 'sectionAr' },
    { key: 'name', required: true },
    { key: 'nameAr' },
    { key: 'description' },
    { key: 'price' },
    { key: 'sizes' },
    { key: 'choice' },
    { key: 'extras' },
    { key: 'type' },
    { key: 'prepArea' },
    { key: 'allergens' },
    { key: 'barcode' },
    { key: 'sku' },
    { key: 'calories' },
  ],
  suppliers: [
    { key: 'name', required: true },
    { key: 'nameAr' },
    { key: 'contactName' },
    { key: 'phone' },
    { key: 'email' },
    { key: 'trn' },
    { key: 'licenceNo' },
    { key: 'licenceExpiresOn' },
    { key: 'termsDays' },
  ],
  ingredients: [
    { key: 'name', required: true },
    { key: 'nameAr' },
    { key: 'unit', required: true },
    { key: 'category' },
    { key: 'openingQty' },
    { key: 'openingPrice' },
    { key: 'reorderLevel' },
    { key: 'usablePercent' },
  ],
  recipes: [
    { key: 'dish', required: true },
    { key: 'ingredient', required: true },
    { key: 'quantity', required: true },
    { key: 'unit', required: true },
  ],
  guests: [
    { key: 'name', required: true },
    { key: 'phone' },
    { key: 'email' },
    { key: 'birthday' },
    { key: 'language' },
    { key: 'tags' },
    { key: 'note' },
    { key: 'companyName' },
    { key: 'marketing' },
  ],
  gift_cards: [
    { key: 'code', required: true },
    { key: 'balance', required: true },
    { key: 'expiresOn' },
    { key: 'phone' },
  ],
  points: [{ key: 'phone', required: true }, { key: 'points', required: true }, { key: 'name' }],
  staff: [
    { key: 'name', required: true },
    { key: 'nameAr' },
    { key: 'role' },
    { key: 'pin' },
    { key: 'email' },
    { key: 'phone' },
    { key: 'job' },
    { key: 'startDate' },
    { key: 'weeklyHours' },
    { key: 'basic' },
    { key: 'housing' },
    { key: 'transport' },
    { key: 'otherPay' },
  ],
}

export const ImportInput = z.object({
  kind: ImportKind,
  /** false only checks the rows and says what would happen. */
  apply: z.boolean(),
  fileName: z.string().trim().max(200).default(''),
  /** One object per row of the file, keyed by column. */
  rows: z
    .array(z.record(z.string().max(40), z.string().max(1000)))
    .min(1)
    .max(2000),
  /** For menus: the menu new items are placed on. */
  menuId: Id.nullish(),
  /** For guests: the people in the file agreed to receive offers where the file says so. */
  consentConfirmed: z.boolean().default(false),
})
export type ImportInput = z.input<typeof ImportInput>

export const ImportRowResult = z.object({
  /** Counting from 1, without the heading row. */
  row: z.int(),
  action: z.enum(['create', 'update', 'skip']),
  name: z.string(),
  /** For menus: what the row says the dish costs, as it was read. */
  priceFils: z.int().optional(),
  problems: z.array(z.object({ field: z.string().nullable(), code: z.string() })),
})
export type ImportRowResult = z.infer<typeof ImportRowResult>

export const ImportOutcome = z.object({
  applied: z.boolean(),
  /** Set when something was taken in, and can be undone. */
  runId: Id.nullable(),
  rows: z.array(ImportRowResult),
})
export type ImportOutcome = z.infer<typeof ImportOutcome>

export const ImportRun = z.object({
  id: Id,
  kind: ImportKind,
  source: z.string(),
  at: IsoDateTime,
  by: z.string(),
  created: z.int(),
  updated: z.int(),
  undoneAt: IsoDateTime.nullable(),
})
export type ImportRun = z.infer<typeof ImportRun>

export const UndoResult = z.object({
  removed: z.int(),
  restored: z.int(),
  /** What stayed because it has been used since, and why. */
  kept: z.array(z.object({ name: z.string(), reason: z.enum(['used', 'changed']) })),
})
export type UndoResult = z.infer<typeof UndoResult>

export const OldTillDay = z.object({
  businessDay: IsoDate,
  /** The day's total typed in from the old till, VAT included. Null: not entered. */
  oldFils: z.int().nullable(),
  /** What this system sold that day, after credit notes. */
  newFils: z.int(),
  note: z.string().nullable(),
})
export type OldTillDay = z.infer<typeof OldTillDay>

/** One line of the old till's report of what it sold. */
export const OldTillItem = z.object({
  name: z.string().trim().min(1).max(200),
  /** Thousandths, as on an invoice. Below zero for what was taken back. */
  qtyMilli: z.int().min(-1_000_000_000).max(1_000_000_000),
  amountFils: z.int().min(-1_000_000_000).max(1_000_000_000).nullable(),
})
export type OldTillItem = z.infer<typeof OldTillItem>

export const OldTillComparison = z.object({
  day: OldTillDay,
  /** Whether the old till's list of what it sold was brought in. */
  hasItems: z.boolean(),
  /** Every dish of either side, those that differ first. Empty without the list. */
  items: z.array(
    z.object({
      name: z.string(),
      nameAr: z.string().nullable(),
      oldNames: z.array(z.string()),
      oldQtyMilli: z.int(),
      newQtyMilli: z.int(),
      oldFils: z.int().nullable(),
      newFils: z.int(),
      differs: z.boolean(),
    }),
  ),
  /** Money taken with invoices here, beside what the old till says. */
  payments: z.array(
    z.object({ method: z.enum(['cash', 'card', 'other']), oldFils: z.int().nullable(), newFils: z.int() }),
  ),
  invoices: z.int(),
})
export type OldTillComparison = z.infer<typeof OldTillComparison>

export const CONNECTION_KEYS = [
  'payments',
  'card_terminal',
  'printer',
  'whatsapp',
  'sms',
  'phone',
  'delivery_apps',
  'couriers',
  'booking_sites',
  'email',
  'ai',
  'einvoice',
  'pictures',
] as const
export const ConnectionKey = z.enum(CONNECTION_KEYS)
export type ConnectionKey = z.infer<typeof ConnectionKey>

/** untried: filled in, and nobody has yet had an answer from the real service. */
export const VenueConnectionState = z.enum(['not_connected', 'connected', 'needs_attention', 'untried'])
export type VenueConnectionState = z.infer<typeof VenueConnectionState>

export const VenueConnection = z.object({
  key: ConnectionKey,
  state: VenueConnectionState,
  /** What is wrong or worth knowing, as codes the screen has words for. */
  notes: z.array(z.string()),
  /** The company or system chosen, when there is one. */
  name: z.string().nullable(),
  /** Who saved the account last, and when. */
  connectedBy: z.string().nullable(),
  connectedAt: IsoDateTime.nullable(),
  /** Null: there is nothing harmless to ask. */
  canCheck: z.boolean(),
  canDisconnect: z.boolean(),
  checked: z
    .object({ ok: z.boolean(), problem: z.string().nullable(), at: IsoDateTime, by: z.string() })
    .nullable(),
  /** To copy into the other company's screen. */
  webhookUrl: z.string().nullable(),
  verifyToken: z.string().nullable(),
  templates: z.array(z.object({ name: z.string(), status: z.string() })),
})
export type VenueConnection = z.infer<typeof VenueConnection>

export const setupApi = {
  connections: endpoint({
    method: 'GET',
    path: '/setup/connections',
    summary: 'Every account the venue brings, and how each stands',
    access: 'setup.manage',
    scope: 'branch',
    only: 'cloud',
    response: z.array(VenueConnection),
  }),
  checkConnection: endpoint({
    method: 'POST',
    path: '/setup/connections/:key/check',
    summary: 'Ask the other side whether a connection works',
    access: 'setup.manage',
    scope: 'branch',
    only: 'cloud',
    params: z.object({ key: ConnectionKey }),
    body: z.object({ businessAccountId: z.string().trim().max(40).optional() }),
    response: z.array(VenueConnection),
  }),
  disconnect: endpoint({
    method: 'POST',
    path: '/setup/connections/:key/disconnect',
    summary: 'Take an account out',
    access: 'setup.manage',
    scope: 'branch',
    only: 'cloud',
    params: z.object({ key: ConnectionKey }),
    response: z.array(VenueConnection),
  }),
  makeDoorItems: endpoint({
    method: 'POST',
    path: '/setup/door-items',
    summary: 'Make what entry and a minimum spend shortfall are charged as',
    access: 'setup.manage',
    wholeCompany: true,
    scope: 'branch',
    response: SetupStatus,
  }),
  status: endpoint({
    method: 'GET',
    path: '/setup',
    summary: 'How far the setup of this branch is',
    access: 'setup.manage',
    scope: 'branch',
    response: SetupStatus,
  }),
  markStep: endpoint({
    method: 'PUT',
    path: '/setup/steps/:key',
    summary: 'Leave a step for later, take it up again, or confirm it is right as it is',
    access: 'setup.manage',
    scope: 'branch',
    params: z.object({ key: StepKey }),
    body: z.object({ mark: z.enum(['skipped', 'done', 'none']) }),
    response: SetupStatus,
  }),
  markCheck: endpoint({
    method: 'PUT',
    path: '/setup/checks/:key',
    summary: 'Tick off a point of the go-live list',
    access: 'setup.manage',
    scope: 'branch',
    params: z.object({ key: CheckKey }),
    body: z.object({ done: z.boolean() }),
    response: SetupStatus,
  }),
  goLive: endpoint({
    method: 'POST',
    path: '/setup/go-live',
    summary: 'Say that the venue now sells with this system',
    access: 'setup.manage',
    scope: 'branch',
    response: SetupStatus,
  }),
  sampleDishes: endpoint({
    method: 'GET',
    path: '/setup/sample-menu',
    summary: 'The dishes of the sample menu that fits this branch',
    access: 'setup.manage',
    scope: 'branch',
    response: z.object({ type: z.string(), dishes: z.array(SampleDish) }),
  }),
  takeSample: endpoint({
    method: 'POST',
    path: '/setup/sample-menu',
    summary: 'Take the sample menu as a draft',
    access: 'setup.manage',
    wholeCompany: true,
    scope: 'branch',
    response: SetupStatus,
  }),
  publishSample: endpoint({
    method: 'POST',
    path: '/setup/sample-menu/publish',
    summary: 'Confirm the ingredients warnings of the sample dishes and put the menu live',
    access: 'setup.manage',
    wholeCompany: true,
    scope: 'branch',
    response: SetupStatus,
  }),
  runImport: endpoint({
    method: 'POST',
    path: '/setup/imports',
    summary: 'Check or take in a file',
    access: 'setup.import',
    scope: 'branch',
    body: ImportInput,
    response: ImportOutcome,
  }),
  listImports: endpoint({
    method: 'GET',
    path: '/setup/imports',
    summary: 'What was brought in from files',
    access: 'setup.import',
    scope: 'branch',
    response: z.array(ImportRun),
  }),
  undoImport: endpoint({
    method: 'POST',
    path: '/setup/imports/:id/undo',
    summary: 'Take a whole import back',
    access: 'setup.import',
    scope: 'branch',
    params: IdParams,
    response: UndoResult,
  }),
  oldTill: endpoint({
    method: 'GET',
    path: '/setup/old-till',
    summary: 'The old till beside this system, day by day',
    access: 'setup.manage',
    scope: 'branch',
    response: z.array(OldTillDay),
  }),
  saveOldTill: endpoint({
    method: 'PUT',
    path: '/setup/old-till/:day',
    summary: "Type in the old till's total of a day",
    access: 'setup.manage',
    scope: 'branch',
    params: z.object({ day: IsoDate }),
    body: z.object({
      /** Null takes the whole day out. */
      amountFils: z.int().min(0).max(1_000_000_000).nullable(),
      note: z.string().max(500).nullish(),
      /** Left out, what was entered before stays. */
      items: z.array(OldTillItem).max(3000).optional(),
      cashFils: z.int().min(0).max(1_000_000_000).nullish(),
      cardFils: z.int().min(0).max(1_000_000_000).nullish(),
    }),
    response: Ok,
  }),
  compareOldTill: endpoint({
    method: 'GET',
    path: '/setup/old-till/:day',
    summary: 'Every difference between the old till and this system on one day',
    access: 'setup.manage',
    scope: 'branch',
    params: z.object({ day: IsoDate }),
    response: OldTillComparison,
  }),
  pairOldTillName: endpoint({
    method: 'PUT',
    path: '/setup/old-till-names',
    summary: 'Say which dish a name of the old till stands for',
    access: 'setup.manage',
    scope: 'branch',
    body: z.object({
      oldName: z.string().trim().min(1).max(200),
      name: z.string().trim().min(1).max(200).nullable(),
    }),
    response: Ok,
  }),
}
